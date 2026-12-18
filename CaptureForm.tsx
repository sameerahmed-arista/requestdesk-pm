"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { captureMessage, type CaptureState } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";

type Option = { id: number; name: string };

export function CaptureForm({ clients }: { clients: Option[] }) {
  const [state, action] = useActionState<CaptureState, FormData>(captureMessage, {});
  const fileInput = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [fileNames, setFileNames] = useState<string[]>([]);

  // Clear the form after a successful capture.
  useEffect(() => {
    if (state.result && state.result.status !== "duplicate") {
      formRef.current?.reset();
      setFileNames([]);
    }
  }, [state.at, state.result]);

  // Paste a screenshot straight into the message box (Ctrl/Cmd + V).
  function onPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const pasted = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/"));
    if (!pasted.length || !fileInput.current) return;
    e.preventDefault();
    const transfer = new DataTransfer();
    for (const f of Array.from(fileInput.current.files ?? [])) transfer.items.add(f);
    pasted.forEach((f, i) => transfer.items.add(new File([f], f.name || `pasted-${Date.now()}-${i}.png`, { type: f.type })));
    fileInput.current.files = transfer.files;
    setFileNames(Array.from(transfer.files).map((f) => f.name));
  }

  return (
    <div className="capture">
      <form action={action} ref={formRef} className="card form">
        <label className="field">
          <span>Message</span>
          <textarea
            name="message"
            rows={9}
            onPaste={onPaste}
            placeholder={"Paste the client's message here: a WhatsApp chat, an email, a Slack or Google Chat thread.\nYou can also paste a screenshot straight into this box."}
          />
        </label>

        <div className="field-row">
          <label className="field">
            <span>Screenshots</span>
            <input
              ref={fileInput}
              type="file"
              name="screenshots"
              accept="image/png,image/jpeg,image/gif,image/webp"
              multiple
              onChange={(e) => setFileNames(Array.from(e.currentTarget.files ?? []).map((f) => f.name))}
            />
            {fileNames.length > 0 && <small className="muted">{fileNames.join(", ")}</small>}
          </label>
          <label className="field">
            <span>Came in via</span>
            <select name="channel" defaultValue="">
              <option value="">Not sure / pasted note</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="gmail">Gmail</option>
              <option value="slack">Slack</option>
              <option value="gchat">Google Chat</option>
            </select>
          </label>
        </div>

        <div className="field-row">
          <label className="field">
            <span>Client (optional, the AI will guess)</span>
            <select name="client_id" defaultValue="">
              <option value="">Let the AI decide</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>From (optional)</span>
            <input name="sender" placeholder="e.g. Sarah at Halo Luxe" />
          </label>
        </div>

        <div className="actions">
          <SubmitButton pendingText="Reading the message…">Log requests with AI</SubmitButton>
        </div>
      </form>

      {state.error && <p className="notice error">{state.error}</p>}
      {state.result && <CaptureResult result={state.result} />}
    </div>
  );
}

function CaptureResult({ result }: { result: NonNullable<CaptureState["result"]> }) {
  if (result.status === "duplicate") return <p className="notice">This message was already logged.</p>;
  if (result.status === "no_request") {
    return (
      <p className="notice">
        The AI found no change request in that message, so nothing was logged. If that's wrong, add it by hand below.
      </p>
    );
  }
  return (
    <div className={`notice ${result.status === "fallback" ? "error" : "success"}`}>
      <p>
        {result.status === "fallback"
          ? "The AI step failed, so the whole message was logged as one request for you to check."
          : `Logged ${result.requests.length} request${result.requests.length === 1 ? "" : "s"}:`}
      </p>
      <ul>
        {result.requests.map((r) => (
          <li key={r.id}>
            <Link href={`/requests/${r.id}`}>{r.title}</Link> <span className="muted">· {r.clientName ?? "client not matched"}</span>
            {r.needsReview && <span className="pill review">Needs review</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
