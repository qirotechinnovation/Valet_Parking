"use strict";

const readline = require("node:readline/promises");
const { stdin, stdout } = require("node:process");
const { makeClient, listAuthUsers } = require("./migrationCommon");

function promptHidden(label) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    throw new Error("Run this command in an interactive terminal so the password can be entered without echo.");
  }

  return new Promise((resolve, reject) => {
    let value = "";
    const finish = (error) => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk) => {
      for (const character of chunk.toString("utf8")) {
        if (character === "\u0003") return finish(new Error("Cancelled."));
        if (character === "\r" || character === "\n") return finish();
        if (character === "\u0008" || character === "\u007f") {
          value = value.slice(0, -1);
        } else if (character >= " ") {
          value += character;
        }
      }
    };

    stdout.write(label);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function main() {
  // Prefer the explicit NEW project variables, but the app's runtime aliases
  // SUPABASE_* are also valid when they point at the same destination project.
  const client = makeClient("NEW", "");
  const rl = readline.createInterface({ input: stdin, output: stdout });
  let email;
  try {
    email = (await rl.question("Supabase Auth email to reset: ")).trim().toLowerCase();
  } finally {
    rl.close();
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Enter a valid Auth email address.");
  }

  const users = await listAuthUsers(client);
  const user = users.find((candidate) => candidate.email?.toLowerCase() === email);
  if (!user) throw new Error("No Supabase Auth user was found for that email in the NEW project.");

  const confirm = readline.createInterface({ input: stdin, output: stdout });
  let confirmation;
  try {
    stdout.write(`Found Auth user ${email}. This changes that account's password.\n`);
    confirmation = (await confirm.question('Type "RESET" to continue: ')).trim();
  } finally {
    confirm.close();
  }
  if (confirmation !== "RESET") {
    console.log("Cancelled. No password was changed.");
    return;
  }

  const password = await promptHidden("New password (input hidden): ");
  const repeated = await promptHidden("Repeat new password (input hidden): ");
  if (password.length < 8) throw new Error("Use a password with at least 8 characters.");
  if (password !== repeated) throw new Error("The entered passwords do not match. No password was changed.");

  const { error } = await client.auth.admin.updateUserById(user.id, { password });
  if (error) throw new Error(`Supabase rejected the password update: ${error.message}`);
  console.log(`Password updated for ${email} in the NEW Supabase project. The password was not printed or saved by this script.`);
}

main().catch((error) => {
  console.error(`Password reset stopped: ${error.message}`);
  process.exitCode = 1;
});

