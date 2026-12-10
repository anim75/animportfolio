import type { Metadata } from "next";
import Script from "next/script";
import "./admin.css";

export const metadata: Metadata = {
  title: "Admin — Tanjim Imtial",
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return (
    <>
      <div id="adm" className="adm">
        <div className="adm-boot"><span className="adm-spin" /> Loading admin…</div>
      </div>
      <Script src="/admin/admin.js?v=32" strategy="afterInteractive" />
    </>
  );
}
