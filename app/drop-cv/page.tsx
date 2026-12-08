import type { Metadata } from "next";
import DropCv from "@/components/DropCv";
import "./dropcv.css";

export const metadata: Metadata = {
  title: "Drop your CV — Tanjim Imtial",
  description: "Share your CV with Tanjim Imtial. Name, phone number and a PDF — that's it.",
};

export default function DropCvPage() {
  return <DropCv />;
}
