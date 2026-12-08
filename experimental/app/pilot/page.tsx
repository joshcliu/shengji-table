import type { Metadata } from "next";
import MovePilot from "@/components/move-pilot";
import "./pilot.css";

export const metadata: Metadata = { title: "Play the next move · Shengji", robots: {index: false} };
export default function Pilot() { return <MovePilot />; }
