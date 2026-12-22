import { MadeBy } from "../components/MadeBy";
import * as api from "../api";

export function LoginScreen({ householdName }: { householdName: string }) {
  return (
    <div className="min-h-dvh flex flex-col items-center justify-center px-6 bg-surface">
      <div className="w-full max-w-[19rem] animate-fade-in">
        <div className="flex flex-col items-center text-center mb-9">
          <img src="/icon-192.png" alt="" className="w-20 h-20 rounded-[1.2rem] shadow-md mb-5" />
          <h1 className="font-display text-[2rem] leading-none font-semibold text-text">Pantry</h1>
          <p className="text-sm text-text-secondary mt-2.5">{householdName}</p>
        </div>

        <button
          onClick={api.signIn}
          className="w-full py-3.5 rounded-2xl bg-accent-500 text-text-on-accent
            font-semibold text-sm shadow-sm hover:bg-accent-600 active:scale-[0.99] transition-all"
        >
          Sign in with a passkey
        </button>

        <p className="text-center text-xs text-text-tertiary mt-8">
          You need to be online to sign in
        </p>
        <MadeBy className="mt-2" />
      </div>
    </div>
  );
}
