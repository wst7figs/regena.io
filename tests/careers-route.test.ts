// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.hoisted(() => vi.fn());
vi.mock("resend", () => ({ Resend: class { emails = { send }; } }));

import { POST } from "@/app/api/careers/route";

const resumeText = "%PDF-1.7 resume";

function apply(overrides: Record<string, string | File> = {}) {
  const form = new FormData();
  Object.entries({
    name: "Avery Smith",
    email: "avery@example.com",
    location: "Toronto · ET",
    role: "Appointment Setter",
    experience: "Booked calls for three service businesses.",
    fit: "I communicate clearly and follow up every time.",
    consent: "on",
    resume: new File([resumeText], "Avery CV.pdf", { type: "application/pdf" }),
    ...overrides,
  }).forEach(([key, value]) => form.set(key, value));
  return POST(new Request("http://localhost/api/careers", { method: "POST", body: form }));
}

const logged: unknown[][] = [];

beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", "test-key");
  vi.stubEnv("REGENA_NOTIFICATION_EMAIL", "team@example.com");
  logged.length = 0;
  for (const level of ["log", "info", "warn", "error"] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => { logged.push(args); });
  }
  send.mockReset().mockResolvedValue({ data: { id: "email-1" }, error: null });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("careers route", () => {
  it("emails the team the résumé, then confirms to the applicant without it", async () => {
    const response = await apply();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, confirmation: "sent" });

    const [team, applicant] = send.mock.calls.map(([message]) => message);
    expect(team).toMatchObject({ to: "team@example.com", replyTo: "avery@example.com" });
    expect(team.attachments).toHaveLength(1);
    expect(team.attachments[0]).toMatchObject({ filename: "avery-cv.pdf", contentType: "application/pdf" });
    expect(Buffer.from(team.attachments[0].content, "base64").toString()).toBe(resumeText);
    expect(applicant).toMatchObject({ to: "avery@example.com" });
    expect(applicant.attachments).toBeUndefined();
    expect(logged).toEqual([]);
  });

  it.each([
    ["refuses the message", () => { send.mockResolvedValue({ data: null, error: { message: "bad address avery@example.com" } }); }],
    ["throws", () => { send.mockRejectedValue(new Error("network down for avery@example.com")); }],
    ["is not set up", () => { vi.stubEnv("RESEND_API_KEY", ""); }],
  ])("never says received when the mailer %s", async (_case, arrange) => {
    arrange();
    const response = await apply();
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.ok).toBe(false);
    expect(body.errors).toEqual(["Your application did not reach us."]);
    expect(send.mock.calls.filter(([message]) => message.to === "avery@example.com")).toHaveLength(0);
    expect(logged).toHaveLength(1);
    expect(JSON.stringify(logged)).not.toMatch(/avery|smith|example\.com/i);
  });

  it("still counts as received when only the confirmation fails", async () => {
    send.mockResolvedValueOnce({ data: { id: "email-1" }, error: null }).mockResolvedValueOnce({ data: null, error: { message: "no" } });
    const response = await apply();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, confirmation: "failed" });
  });

  it("takes a Word file from a device that doesn't know its type", async () => {
    const response = await apply({ resume: new File(["word"], "cv.docx") });
    expect(response.status).toBe(200);
    expect(send.mock.calls[0][0].attachments[0]).toMatchObject({ filename: "cv.docx", contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  });

  it("sends nothing for an invalid application", async () => {
    const response = await apply({ email: "nope" });
    expect(response.status).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });
});
