export function applyMigrations(database: { run(text: string): Promise<unknown>; rows(text: string): Promise<{ name: string }[]> }): Promise<string[]>;
