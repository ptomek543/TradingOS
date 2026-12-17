import { Suspense } from "react";
import { App } from "@/components/backtest/App";

export default function Home() {
  return (
    <Suspense fallback={<div className="h-screen bg-[#131722]" />}>
      <App />
    </Suspense>
  );
}
