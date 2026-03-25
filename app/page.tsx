import Link from "next/link";

// --- Sub-Components for Uniformity ---

const NavLink = ({ label }: { label: string }) => (
  <a
    className="text-[#2ae500]/50 font-headline uppercase tracking-[0.15em] text-[0.6875rem] hover:text-[#2ae500] hover:bg-[#2ae500]/10 transition-colors px-2 py-1"
    href="#"
  >
    {label}
  </a>
);

const MenuButton = ({
  children,
  primary = false,
}: {
  children: React.ReactNode;
  primary?: boolean;
}) => {
  if (primary) {
    return (
      <Link
        href="/gaming"
        className="group relative w-full py-4 bg-primary text-on-primary font-headline font-black text-xl tracking-[0.2em] transition-all duration-75 active:scale-95 shadow-[0_0_30px_rgba(42,229,0,0.3)] text-center block"
      >
        <span className="absolute left-[-20px] top-1/2 -translate-y-1/2 text-primary group-hover:left-[-30px] transition-all">
          [
        </span>
        {children}
        <span className="absolute right-[-20px] top-1/2 -translate-y-1/2 text-primary group-hover:right-[-30px] transition-all">
          ]
        </span>
      </Link>
    );
  }
  return (
    <button className="group relative w-full py-4 bg-transparent border border-outline-variant/20 text-on-surface font-headline font-bold text-xl tracking-[0.2em] hover:bg-primary/10 hover:text-primary transition-all duration-300">
      {children}
    </button>
  );
};

const HudMetric = ({ label, value }: { label: string; value: string }) => (
  <div className="flex justify-between font-mono text-[0.5rem]">
    <span className="text-on-surface/60">{label}</span>
    <span className="text-primary">{value}</span>
  </div>
);

// --- Main Page Component ---

export default function Home() {
  return (
    <div className="bg-surface text-on-surface font-body overflow-hidden min-h-screen">
      {/* Background Environment */}
      <div className="fixed inset-0 z-0 grayscale-[0.4] brightness-[0.3]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          alt="Post-apocalyptic abandoned city street at dusk"
          className="w-full h-full object-cover"
          src="https://lh3.googleusercontent.com/aida-public/AB6AXuBg8oExhf0-UoarL5WpWwy7FNo-GlAyEH-6elq_h9JXmOE_jjGnjMm42Tf7UseODBjZ1do8y-mrPzj5FYNSL2N54pXW10LTggEP326EaXQ9u6P4M1fAddsAO_mDM7vKivK0rvaIwbKAXkRkwC4w3IGCyvMhU4JXJ8ZPTl597ixoGE5kEO8C3wq5biAXAbn4z_HSGzb1__rN673AxVOIUhpHdyKy6W-hNewqVSkZjcUG9eU8QqxPgieBAda6jr-rRs-qUu4mIkyiaA"
        />
      </div>

      {/* HUD Overlay Vignette */}
      <div className="fixed inset-0 z-10 pointer-events-none bg-[radial-gradient(circle_at_center,transparent_0%,rgba(19,19,19,0.9)_90%)]" />

      {/* Top Navigation */}
      <header className="fixed top-0 left-0 right-0 z-50 flex justify-between items-center px-10 py-8 bg-gradient-to-b from-[#131313] to-transparent">
        <div className="text-2xl font-black tracking-tighter text-[#2ae500] drop-shadow-[0_0_8px_rgba(42,229,0,0.4)] font-headline">
          ZOMBIE SHOOTER
        </div>
        <nav className="hidden md:flex gap-8 items-center">
          <NavLink label="STAGING" />
          <NavLink label="ARSENAL" />
          <NavLink label="RECORDS" />
        </nav>
        <div className="font-headline uppercase tracking-[0.15em] text-[0.6875rem] text-[#2ae500] bg-[#2ae500]/10 px-3 py-1 border border-[#2ae500]/20">
          SYSTEM_STATUS: OK
        </div>
      </header>

      {/* Main Content Canvas */}
      <main className="relative z-20 h-screen flex flex-col items-center justify-center px-6 md:px-20">
        {/* Massive Title */}
        <div className="mb-20 text-center">
          <h1 className="font-headline font-black text-6xl md:text-9xl tracking-tighter text-primary leading-none select-none drop-shadow-[0_0_15px_rgba(42,229,0,0.5)]">
            Type
            <div className="block">Shoot</div>
          </h1>
          <p className="font-label text-primary/40 tracking-[0.5em] mt-4 text-xs uppercase">
            FPS Tactical Typing Survival System v4.02
          </p>
        </div>

        {/* Menu Options */}
        <div className="flex flex-col items-center gap-6 w-full max-w-md">
          <MenuButton primary>START GAME</MenuButton>
          <MenuButton>SETTINGS</MenuButton>
          <MenuButton>RECORDS</MenuButton>
        </div>

        {/* Peripheral HUD (Left) */}
        <div className="fixed left-8 md:left-24 bottom-16 text-left space-y-4 max-w-xs hidden sm:block">
          <div className="bg-surface-container-low p-4 backdrop-blur-md border-l-4 border-secondary">
            <h3 className="font-headline text-[0.6rem] text-secondary tracking-[0.2em] font-bold uppercase mb-1">
              Infection Progress
            </h3>
            <div className="w-full h-1 bg-surface-container-highest">
              <div className="bg-secondary h-full w-[85%]" />
            </div>
            <p className="font-mono text-[0.5rem] mt-2 text-on-surface/50 tracking-widest">
              THREAT_LEVEL: OMEGA
            </p>
          </div>
          <div className="text-[0.6rem] text-primary/30 font-mono tracking-tighter uppercase">
            LATENCY: 14MS <br />
            ENCRYPTION: AES-256 <br />
            LOCATION: SECTOR_7G
          </div>
        </div>

        {/* Peripheral HUD (Right) */}
        <div className="fixed right-8 md:right-24 bottom-16 text-right space-y-4 max-w-xs hidden sm:block">
          <div className="bg-surface-container-low p-4 backdrop-blur-md border-r-4 border-primary">
            <h3 className="font-headline text-[0.6rem] text-primary tracking-[0.2em] font-bold uppercase mb-1">
              Global Leaderboard
            </h3>
            <div className="space-y-1">
              <HudMetric label="01. GHOST_STRIKE" value="144 WPM" />
              <HudMetric label="02. CYBER_PUNK" value="138 WPM" />
            </div>
          </div>
          <div className="text-[0.6rem] text-primary/30 font-mono tracking-tighter uppercase">
            HARDWARE: OPTIMIZED <br />
            RESOURCES: CRITICAL <br />
            WAVE: PRE_START
          </div>
        </div>
      </main>

      {/* Bottom Navigation (Mobile Only) */}
      <nav className="fixed bottom-0 left-0 w-full z-50 flex justify-between items-end px-12 pb-8 md:hidden">
        <div className="flex flex-col items-center justify-center text-[#ffb4a8]/30 p-4 font-mono text-[0.75rem] tracking-widest">
          <span className="material-symbols-outlined">target</span>
          <span>AMMO</span>
        </div>
        <div className="flex flex-col items-center justify-center bg-[#920703] text-[#ffb4a8] p-4 animate-pulse font-mono text-[0.75rem] tracking-widest">
          <span className="material-symbols-outlined">waves</span>
          <span>WAVE_GEN</span>
        </div>
        <div className="flex flex-col items-center justify-center text-[#ffb4a8]/30 p-4 font-mono text-[0.75rem] tracking-widest">
          <span className="material-symbols-outlined">warning</span>
          <span>THREAT_LVL</span>
        </div>
      </nav>

      {/* Scanline Effect */}
      <div className="fixed inset-0 pointer-events-none z-[60] opacity-[0.03] bg-[linear-gradient(rgba(18,16,16,0)_50%,rgba(0,0,0,0.25)_50%),linear-gradient(90deg,rgba(255,0,0,0.06),rgba(0,255,0,0.02),rgba(0,0,255,0.06))] bg-[length:100%_2px,3px_100%]" />
    </div>
  );
}
