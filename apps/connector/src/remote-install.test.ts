import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  installConnectorOverSsh,
  installerInvocation,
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
      installConnectorOverSsh({ ...request, sshAlias: "-oProxyCommand=x" }, run, {}),
    ).rejects.toThrow("Invalid SSH host alias.");
    expect(run).not.toHaveBeenCalled();
  });

  it("runs one batch-mode ssh command on the machine", async () => {
    const run = vi.fn().mockResolvedValue(undefined);

    await expect(installConnectorOverSsh(request, run, {})).resolves.toEqual({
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

    const failure = await installConnectorOverSsh(request, run, {}).catch(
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
      const failure = await installConnectorOverSsh(
        request,
        vi.fn().mockRejectedValue({ code: 1, stderr }),
        {},
      ).catch((error: unknown) => error);
      expect(failure).toMatchObject({
        message:
          "laptop runs Windows, where a Host Connector cannot be installed yet. It keeps working over SSH.",
        // No command run by hand would get past it either.
        code: "machine_unsupported",
      });
    }
  });

  it("leaves other failures for a command run by hand", async () => {
    const failure = await installConnectorOverSsh(
      request,
      vi.fn().mockRejectedValue({ code: 255, stderr: "" }),
      {},
    ).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as { code?: string }).code).toBeUndefined();
  });

  it("tells an unreachable machine and a timeout apart", async () => {
    await expect(
      installConnectorOverSsh(
        request,
        vi.fn().mockRejectedValue({ code: 255, stderr: "" }),
        {},
      ),
    ).rejects.toThrow("Could not reach laptop over SSH.");
    await expect(
      installConnectorOverSsh(
        request,
        vi.fn().mockRejectedValue({ killed: true, stderr: "partial" }),
        {},
      ),
    ).rejects.toThrow("did not finish in time");
  });
});

describe("running the installer without the release downloads", () => {
  const directories: string[] = [];
  afterEach(async () => {
    await Promise.all(
      directories.splice(0).map((directory) =>
        rm(directory, { recursive: true, force: true }),
      ),
    );
  });
  async function installerFile(): Promise<string> {
    const directory = await mkdtemp(path.join(os.tmpdir(), "connector-installer-"));
    directories.push(directory);
    const file = path.join(directory, "install-connector.sh");
    await writeFile(file, "#!/bin/sh\necho installer\n");
    return file;
  }

  it("downloads the installer for the release when nothing replaces it", async () => {
    await expect(installerInvocation("0.23.0", ["--upgrade"], {})).resolves.toEqual({
      command: `sh -c ${shellQuote(
        "installer=$(curl --proto '=https' --tlsv1.2 -fsSL 'https://overtchat.com/install/connector/0.23.0')" +
          ` && printf '%s\\n' "$installer" | sh -s -- --upgrade`,
      )}`,
    });
    await expect(installerInvocation("next", ["--upgrade"], {})).rejects.toThrow(
      "Invalid Host Connector version.",
    );
  });

  it("sends an installer from this machine over the connection instead", async () => {
    const file = await installerFile();

    await expect(
      installerInvocation("0.23.0", ["--upgrade"], {
        OVERTCHAT_CONNECTOR_INSTALLER_FILE: file,
      }),
    ).resolves.toEqual({
      command: `sh -c ${shellQuote("sh -s -- --upgrade")}`,
      stdin: "#!/bin/sh\necho installer\n",
    });
  });

  it("points the installer at release files already on the other machine", async () => {
    const file = await installerFile();
    const environment = {
      OVERTCHAT_CONNECTOR_RELEASE_DIRECTORY: "/tmp/it's here",
    };

    const downloaded = await installerInvocation("0.23.0", ["--upgrade"], environment);
    expect(downloaded.stdin).toBeUndefined();
    // Set for the installer itself, after the pipe that feeds it.
    expect(downloaded.command).toBe(
      `sh -c ${shellQuote(
        "installer=$(curl --proto '=https' --tlsv1.2 -fsSL 'https://overtchat.com/install/connector/0.23.0')" +
          ` && printf '%s\\n' "$installer" | OVERTCHAT_CONNECTOR_RELEASE_DIRECTORY='/tmp/it'\\''s here' sh -s -- --upgrade`,
      )}`,
    );

    const sent = await installerInvocation("0.23.0", ["--upgrade"], {
      ...environment,
      OVERTCHAT_CONNECTOR_INSTALLER_FILE: file,
    });
    expect(sent.command).toBe(
      `sh -c ${shellQuote(
        "OVERTCHAT_CONNECTOR_RELEASE_DIRECTORY='/tmp/it'\\''s here' sh -s -- --upgrade",
      )}`,
    );
  });

  it("writes the installer to the remote shell when installing over SSH", async () => {
    const file = await installerFile();
    const run = vi.fn().mockResolvedValue("");

    await installConnectorOverSsh(request, run, {
      OVERTCHAT_CONNECTOR_INSTALLER_FILE: file,
    });

    const [args, options] = run.mock.calls[0]! as [string[], { stdin?: string }];
    expect(options.stdin).toBe("#!/bin/sh\necho installer\n");
    expect(args.at(-1)).toBe(
      `sh -c ${shellQuote(
        "sh -s -- --server 'https://chat.example.com' --pair-code 'ocp_pair.secret' --name 'yash'\\''s laptop'",
      )}`,
    );
  });

  it("fails before any SSH command when the named installer is missing", async () => {
    const run = vi.fn();

    await expect(
      installConnectorOverSsh(request, run, {
        OVERTCHAT_CONNECTOR_INSTALLER_FILE: path.join(os.tmpdir(), "missing-installer.sh"),
      }),
    ).rejects.toThrow("ENOENT");
    expect(run).not.toHaveBeenCalled();
  });
});
