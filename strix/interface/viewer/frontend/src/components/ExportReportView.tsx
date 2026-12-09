import { useState } from "react";
import {
  ArrowLeft,
  Download,
  ShieldCheck,
  Lock,
  Copy,
  Check,
  Loader2,
  AlertCircle,
} from "lucide-react";
import { downloadReport } from "@/data/serverSource";

/**
 * Local report export page. One click builds the encrypted PDF on this
 * machine and downloads it in the browser; the one-time password is shown
 * afterwards. No email, no account, nothing leaves the local viewer.
 */

type Step = "disclosure" | "sending" | "password";

interface ExportReportViewProps {
  activeRun: string | null;
  onExit: () => void;
}

const DOWNLOAD_ERRORS: Record<string, string> = {
  run_not_finished: "This run is still in progress. Wait for it to finish, then export.",
  unknown_run: "That run could not be found on this machine.",
  unavailable: "Could not generate the report. Try again.",
};

export default function ExportReportView({ activeRun, onExit }: ExportReportViewProps) {
  const [step, setStep] = useState<Step>("disclosure");
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [filename, setFilename] = useState("");
  const [copied, setCopied] = useState(false);

  const doDownload = async () => {
    setStep("sending");
    setError(null);
    const result = await downloadReport(activeRun);
    if (result.ok) {
      setPassword(result.password);
      setFilename(result.filename);
      setStep("password");
      return;
    }
    setError(DOWNLOAD_ERRORS[result.error] ?? DOWNLOAD_ERRORS.unavailable);
    setStep("disclosure");
  };

  const copyPassword = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard may be unavailable; the password is visible to copy manually */
    }
  };

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <button
        onClick={onExit}
        className="cursor-pointer inline-flex items-center gap-1.5 text-sm text-[#888] transition-colors hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to results
      </button>

      <div className="flex items-center gap-2">
        <Download className="h-5 w-5 text-[#888]" aria-hidden="true" />
        <h1 className="text-2xl font-semibold text-white">Export report to PDF</h1>
      </div>

      <div
        className="w-full rounded-2xl bg-[rgba(255,255,255,0.02)] p-6"
        style={{ border: "1px solid #2a2a2a" }}
      >
        <p className="mb-4 text-xs text-[#666]">
          Generated and downloaded locally — no email, no sign-up
        </p>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2">
            <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-red-400" aria-hidden="true" />
            <p className="text-xs text-red-300">{error}</p>
          </div>
        )}

        {step === "disclosure" && (
          <div className="space-y-4">
            <div
              className="space-y-2.5 rounded-lg p-3.5"
              style={{ border: "1px solid #222", background: "rgba(255,255,255,0.02)" }}
            >
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-400" aria-hidden="true" />
                <p className="text-xs leading-relaxed text-[#aaa]">
                  We generate an <span className="text-white">encrypted PDF</span> right here on
                  your machine and download it. Nothing leaves this computer.
                </p>
              </div>
              <div className="flex items-start gap-2.5">
                <Lock className="mt-0.5 h-4 w-4 flex-shrink-0 text-[#888]" aria-hidden="true" />
                <p className="text-xs leading-relaxed text-[#aaa]">
                  Only you hold the password; ARCX can&apos;t read it.
                </p>
              </div>
            </div>
            <button
              onClick={() => void doDownload()}
              className="w-full cursor-pointer rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-black transition-opacity hover:opacity-90"
            >
              Download PDF
            </button>
          </div>
        )}

        {step === "sending" && (
          <div className="flex flex-col items-center gap-3 py-8">
            <Loader2 className="h-6 w-6 animate-spin text-white" aria-hidden="true" />
            <p className="text-sm text-[#aaa]">Generating and encrypting locally...</p>
          </div>
        )}

        {step === "password" && (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2.5">
              <Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-400" aria-hidden="true" />
              <p className="text-xs text-emerald-200">
                Downloaded. Open the PDF with this password.
              </p>
            </div>
            <div>
              <span className="mb-1.5 block text-xs text-[#888]">Your one-time password</span>
              <div
                className="flex items-center gap-2 rounded-lg bg-black p-3"
                style={{ border: "1px solid #2a2a2a" }}
              >
                <code className="flex-1 break-all font-mono text-base text-white">{password}</code>
                <button
                  onClick={() => void copyPassword()}
                  className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs text-[#aaa] transition-colors hover:bg-[rgba(255,255,255,0.06)] hover:text-white"
                  style={{ border: "1px solid #2a2a2a" }}
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
              <p className="mt-2 text-xs text-[#666]">
                Save this now. ARCX never stores it, so we cannot show it again. File:{" "}
                <span className="font-mono text-[#888]">{filename}</span>
              </p>
            </div>
            <button
              onClick={onExit}
              className="w-full cursor-pointer rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[rgba(255,255,255,0.06)]"
              style={{ border: "1px solid #2a2a2a" }}
            >
              Done
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
