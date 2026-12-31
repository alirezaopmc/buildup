"use client";

import { Button } from "@manovaspace/ui";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="fa" dir="rtl">
      <body>
        <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center gap-4 px-6 text-center">
          <h1 className="text-xl font-semibold">خطایی رخ داد</h1>
          <p className="text-sm text-muted-foreground">
            در بارگذاری برنامه مشکلی پیش آمد.
          </p>
          <Button type="button" onClick={reset}>
            تلاش مجدد
          </Button>
        </main>
      </body>
    </html>
  );
}
