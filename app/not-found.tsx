import Link from "next/link";

export default function NotFound() {
  return (
    <div className="grid min-h-dvh place-items-center px-6 text-center">
      <div>
        <p className="font-display text-5xl font-semibold">Lost?</p>
        <p className="mt-3 text-muted-foreground">Ralph sniffed everywhere but couldn&apos;t find that page.</p>
        <Link href="/" className="mt-6 inline-flex h-11 items-center rounded-2xl bg-primary px-5 font-medium text-primary-foreground">
          Back home
        </Link>
      </div>
    </div>
  );
}
