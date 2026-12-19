import type { Metadata } from "next";
import { FleetDashboard } from "@/components/fleet-dashboard";

export const metadata: Metadata = { title: "機器接続ガイド" };

export default function ScannerSettingsPage() {
  return <FleetDashboard view="settingsScanner" />;
}
