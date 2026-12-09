"use client";

import { useRef, useState } from "react";

const MAX = 4 * 1024 * 1024;
const ROLES = ["Product", "DCB & VAS Business"];
const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default function DropCv() {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);
  const inp = useRef<HTMLInputElement>(null);

  const pick = (f?: File | null) => {
    setErr("");
    if (!f) return;
    if (f.type !== "application/pdf" && !/\.pdf$/i.test(f.name)) return setErr("Only PDF files are accepted.");
    if (f.size > MAX) return setErr("PDF must be 4 MB or smaller.");
    setFile(f);
  };

  const toggleTheme = () => {
    const h = document.documentElement;
    const t = h.dataset.theme === "light" ? "dark" : "light";
    h.dataset.theme = t;
    try {
      localStorage.setItem("ti_theme3", t);
    } catch {}
  };

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    setErr("");
    if (name.trim().length < 2) return setErr("Please enter your name.");
    if (phone.replace(/\D/g, "").length < 8) return setErr("Please enter a valid phone number.");
    if (!role) return setErr("Please select the role you are applying for.");
    if (!file) return setErr("Please attach your CV as a PDF.");
    const fd = new FormData(e.currentTarget);
    fd.set("cv", file);
    setBusy(true);
    try {
      const r = await fetch("/api/cv", { method: "POST", body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Upload failed, please try again.");
      setDone(true);
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Upload failed, please try again.");
    } finally {
      setBusy(false);
    }
  };

  const filled = (name.trim() ? 25 : 0) + (phone.replace(/\D/g, "").length >= 8 ? 25 : 0) + (role ? 20 : 0) + (file ? 30 : 0);

  return (
    <div className="dcv">
      <div className="dcv-bg" aria-hidden="true"><i /><i /><i /></div>
      <header className="dcv-top wrap">
        <a href="/" className="dcv-logo">
          <span className="dcv-av"><img src="/assets/avatar.jpg" alt="" /></span>
          <span>Tanjim Imtial</span>
        </a>
        <div className="dcv-tr">
          <a href="/" className="dcv-back">← Portfolio</a>
          <button className="tog" onClick={toggleTheme} aria-label="Switch colour theme">
            <svg className="moon" viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></svg>
            <svg className="sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.5" /><g stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></g></svg>
          </button>
        </div>
      </header>

      <main className="wrap dcv-main">
        <div className="dcv-copy">
          <span className="dcv-tag">📄 Open for talent</span>
          <h1 className="h2">Drop your <span className="gtext">CV</span>.</h1>
          <p className="lead">Want to work on products that reach millions? Leave your name, number and CV — I read every one and will reach out when there&apos;s a fit.</p>
          <ul className="dcv-pts">
            <li><b>01</b>Your name</li>
            <li><b>02</b>Phone number</li>
            <li><b>03</b>Role you&apos;re applying for</li>
            <li><b>04</b>CV as PDF (max 4 MB)</li>
          </ul>
        </div>

        <div className="ibox dcv-box">
          {done ? (
            <div className="dcv-done">
              <div className="dcv-check">✓</div>
              <h3>CV received, <span className="gtext">{name.trim().split(" ")[0]}</span>!</h3>
              <p>Thanks for sharing. Your CV for <b>{role}</b> is in. I&apos;ll get in touch on <b>{phone}</b> if there&apos;s a match.</p>
              <a href="/" className="btn btn-glow">Back to portfolio <span className="ar">→</span></a>
            </div>
          ) : (
            <form onSubmit={submit} autoComplete="on" noValidate>
              <div className="ihead"><b>Submit your <span className="gtext">CV</span></b><span className="pbar"><i style={{ width: `${filled}%` }} /></span><span className="ppct">{filled}%</span></div>
              <input type="text" name="website" tabIndex={-1} autoComplete="off" className="dcv-hp" aria-hidden="true" />
              <div className="f"><input id="cvn" name="name" placeholder=" " maxLength={60} value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" /><label htmlFor="cvn">Full name</label></div>
              <div className="f"><input id="cvp" name="phone" type="tel" inputMode="tel" placeholder=" " maxLength={24} value={phone} onChange={(e) => setPhone(e.target.value)} required autoComplete="tel" /><label htmlFor="cvp">Phone number</label></div>
              <select name="role" className="selfull dcv-role" value={role} onChange={(e) => setRole(e.target.value)} required aria-label="Role">
                <option value="">Select role</option>
                {ROLES.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
              <div
                className={`dcv-drop${drag ? " on" : ""}${file ? " has" : ""}`}
                role="button"
                tabIndex={0}
                onClick={() => inp.current?.click()}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inp.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}
              >
                <input ref={inp} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => pick(e.target.files?.[0])} />
                {file ? (
                  <>
                    <span className="dcv-ic">📄</span>
                    <span className="dcv-fn"><b>{file.name}</b><small>{kb(file.size)} · tap to change</small></span>
                    <button type="button" className="dcv-x" aria-label="Remove file" onClick={(e) => { e.stopPropagation(); setFile(null); if (inp.current) inp.current.value = ""; }}>✕</button>
                  </>
                ) : (
                  <>
                    <span className="dcv-ic">⬆</span>
                    <span className="dcv-fn"><b>Attach your CV</b><small>Drag &amp; drop or tap to choose · PDF, max 4 MB</small></span>
                  </>
                )}
              </div>
              {err && <p className="dcv-err">{err}</p>}
              <button className="btn btn-glow dcv-send" type="submit" disabled={busy}>
                {busy ? "Uploading…" : <>Send my CV <span className="ar">→</span></>}
              </button>
              <p className="dcv-note">🔒 Your CV is stored privately — only Tanjim can see it.</p>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
