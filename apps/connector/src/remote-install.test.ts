import { describe, expect, it, vi } from "vitest";
import {
  installConnectorOverSsh,
  remoteInstallCommand,
  type RemoteConnectorInstall,
} from "./remote-install.js";
import { shellQuote } from "./ssh.js";

const request: RemoteConnectorInstall = {
  type: "install_connector",
  sshAlias: "laptop",
  version: "0.22.0",
  serverUrl: "https://chat.example.com",
  pairCode: "ocp_pair.secret",
  name: "yash's laptop",
  allowInsecureHttp: false,
};

describe("installing a Host Connector over SSH", () => {
  it("runs the release installer under sh, whatever the login shell is", () => {
    const installer =
      "installer=$(curl --proto '=https' --tlsv1.2 -fsSL 'https://overtchat.com/install/connector/0.22.0')" +
      ` && printf '%s\\n' "$installer" | sh -s -- --server 'https://chat.example.com' --pair-code 'ocp_pair.secret'` +
      " --name 'yash'\\''s laptop'";

    expect(remoteInstallCommand(request)).toBe(`sh -c ${shellQuote(installer)}`);
    expect(
      remoteInstallCommand({ ...request, allowInsecureHttp: true }),
    ).toBe(`sh -c ${shellQuote(`${installer} --allow-insecure-http`)}`);
  });

  it("refuses a version that is not a release and an unsafe alias", async () => {
    const run = vi.fn();

    expect(() =>
      remoteInstallCommand({ ...request, version: "0.22.0; rm -rf ~" }),
    ).toThrow("Invalid Host Connector version.");
    await expect(
      installConnectorOverSsh({ ...request, sshAlias: "-oProxyCommand=x" }, run),
    ).rejects.toThrow("Invalid SSH host alias.");
    expect(run).not.toHaveBeenCalled();
  });

  it("runs one batch-mode ssh command on the machine", async () => {
    const run = vi.fn().mockResolvedValue(undefined);

    await expect(installConnectorOverSsh(request, run)).resolves.toEqual({
      installed: true,
    });

    const args = run.mock.calls[0]![0] as string[];
    expect(args).toEqual(
      expect.arrayContaining(["-o", "BatchMode=yes", "laptop"]),
    );
    expect(args.at(-1)).toBe(remoteInstallCommand(request));
  });

  it("reports the installer's last lines without the pairing code", async () => {
    const run = vi.fn().mockRejectedValue({
      code: 1,
      stderr: [
        ...Array.from({ length: 12 }, (_, index) => `step ${index}`),
        "",
        "Log in to the macOS desktop and retry as that user without sudo.",
      ].join("\n"),
    });

    const failure = await installConnectorOverSsh(request, run).catch(
      (error: Error) => error.message,
    );

    expect(failure).toContain("The Host Connector install on laptop failed:");
    expect(failure).toContain(
      "Log in to the macOS desktop and retry as that user without sudo.",
    );
    expect(failure).not.toContain("step 3");
    expect(failure).not.toContain("ocp_pair.secret");
  });

  it("says so when the machine runs Windows", async () => {
    for (const stderr of [
      "'sh' is not recognized as an internal or external command,\r\noperable program or batch file.",
      "sh : The term 'sh' is not recognized as the name of a cmdlet, function, script file, or operable program.",
    ]) {
      await expect(
        installConnectorOverSsh(
          request,
          vi.fn().mockRejectedValue({ code: 1, stderr }),
        ),
      ).rejects.toThrow(
        "laptop runs Windows, where a Host Connector cannot be installed over SSH. It keeps working over SSH.",
      );
    }
  });

  it("tells an unreachable machine and a timeout apart", async () => {
    await expect(
      installConnectorOverSsh(
        request,
        vi.fn().mockRejectedValue({ code: 255, stderr: "" }),
      ),
    ).rejects.toThrow("Could not reach laptop over SSH.");
    await expect(
      installConnectorOverSsh(
        request,
        vi.fn().mockRejectedValue({ killed: true, stderr: "partial" }),
      ),
    ).rejects.toThrow("did not finish in time");
  });
});
