/**
 * Who is playing. Clerk keeps the accounts, and gives the game in the browser a signed proof of who you are, good for a minute.
 * Reading that proof needs no question to Clerk, apart from its public key once in a while.
 */
import { createClerkClient, verifyToken } from '@clerk/backend';
import { TokenVerificationError, isClerkAPIResponseError } from '@clerk/backend/errors';

export interface Keys {
  readonly CLERK_SECRET_KEY: string;
}

export interface Door {
  /** The ID of the account a request comes from, or null. */
  whoIs(request: Request): Promise<string | null>;
  /** Asks Clerk itself. */
  exists(user: string): Promise<boolean>;
  /** Deletes the account, and ends all of its sessions. */
  close(user: string): Promise<void>;
}

/** What went wrong with the proof, not with asking for the key. */
const isBadProof = (error: unknown) => error instanceof TokenVerificationError && (error.reason.startsWith('token-') || error.reason === 'jwk-kid-mismatch');

export function openDoor({ CLERK_SECRET_KEY: secretKey }: Keys): Door {
  const { users } = createClerkClient({ secretKey, telemetry: { disabled: true } });
  /** False if there is no such account. */
  const found = async (answer: Promise<unknown>) => {
    try {
      await answer;
      return true;
    } catch (error) {
      if (isClerkAPIResponseError(error) && error.status === 404) return false;
      throw error;
    }
  };

  return {
    async whoIs(request) {
      const token = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
      if (!token) return null;
      try {
        // Only a proof that was made for the game's own address counts.
        const { sub, sts } = await verifyToken(token, { secretKey, authorizedParties: [new URL(request.url).origin] });
        // Pending: Clerk still wants something from you, such as a new password.
        return sts === 'pending' ? null : sub;
      } catch (error) {
        // While Clerk can't be reached nobody is signed out. The game tries again later.
        if (!isBadProof(error)) throw error;
        return null;
      }
    },
    exists: (user) => found(users.getUser(user)),
    close: async (user) => void (await found(users.deleteUser(user))),
  };
}
