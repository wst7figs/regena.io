import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CareersApplication } from "@/components/careers-application";

afterEach(() => vi.unstubAllGlobals());

describe("careers form", () => {
  it.each([
    ["the server says no", () => Promise.resolve(Response.json({ ok: false, errors: ["Your application did not reach us."] }, { status: 503 }))],
    ["the answers are refused", () => Promise.resolve(Response.json({ ok: false, errors: ["Select a valid role."] }, { status: 400 }))],
    ["the host refuses the request", () => Promise.resolve(new Response("Request Entity Too Large", { status: 413 }))],
    ["the network drops", () => Promise.reject(new TypeError("offline"))],
  ])("shows another way to apply when %s", async (_case, answer) => {
    vi.stubGlobal("fetch", vi.fn(answer));
    const { container } = render(<CareersApplication />);
    fireEvent.submit(container.querySelector("form")!);
    expect(await screen.findByText(/contact@regena\.io/)).toBeVisible();
    expect(screen.queryByText(/application received/i)).toBeNull();
  });
});
