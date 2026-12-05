import { mkdir, open } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, resolve } from "node:path";
import { accountSetupLink } from "../lib/server/account-provisioning";
import { getAuthPool } from "../lib/auth";

async function main() {
  const email = process.env.COHOST_OWNER_EMAIL?.trim().toLowerCase();
  const output = process.env.COHOST_OWNER_SETUP_FILE;
  if (!email || !output)
    throw new Error(
      "Set COHOST_OWNER_EMAIL and an absolute COHOST_OWNER_SETUP_FILE path.",
    );
  if (resolve(output) !== output)
    throw new Error(
      "COHOST_OWNER_SETUP_FILE must be an absolute private file path.",
    );
  const setup = await accountSetupLink({
    email,
    name: "Property owner",
    owner: true,
  });
  await mkdir(dirname(output), { recursive: true, mode: 0o700 });
  const file = await open(
    output,
    constants.O_WRONLY |
      constants.O_CREAT |
      constants.O_TRUNC |
      constants.O_NOFOLLOW,
    0o600,
  );
  try {
    await file.chmod(0o600);
    await file.writeFile(`${setup.url}\n`);
  } finally {
    await file.close();
  }
  // This is a credential. Never print the link or email to terminal/deployment logs.
  console.log(
    `Owner setup link saved privately to ${output}. It expires in one hour.`,
  );
}

main()
  .catch(() => {
    console.error(
      "Owner account setup failed. Check the private environment and database migration.",
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await getAuthPool().end();
    } catch {}
  });
