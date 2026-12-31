"use client";

import { Button } from "@manovaspace/ui";
import { useEffect, useState } from "react";

import "./globals.css";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [isEn, setIsEn] = useState(false);

  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      (window.location.pathname === "/en" ||
        window.location.pathname.startsWith("/en/"))
    ) {
      setIsEn(true);
    }
  }, []);

  return (
    <html lang={isEn ? "en" : "fa"} dir={isEn ? "ltr" : "rtl"}>
      <body>
        <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center gap-4 px-6 text-center">
          <h1 className="text-xl font-semibold">
            {isEn ? "Something went wrong" : "خطایی رخ داد"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {isEn
              ? "An unexpected error occurred while loading the application."
              : "در بارگذاری برنامه مشکلی پیش آمد."}
          </p>
          <Button type="button" onClick={reset}>
            {isEn ? "Try again" : "تلاش مجدد"}
          </Button>
        </main>
      </body>
    </html>
  );
}
