// The log in page and the change password box.
import * as backend from "./backend.js";
import { $, toast } from "./ui.js";

const MIN_PASSWORD = 8;
const form = $("auth-form");
let registering = false;

const COLORS = ["red", "blue", "black", "green", "purple"]; // Each is a [data-colors] rule in style.css.

/** Gives the log in page the next background colors each time the site is opened or refreshed. */
function changeColors() {
  let next = Math.floor(Math.random() * COLORS.length);
  try {
    const last = COLORS.indexOf(localStorage.getItem("login-colors"));
    if (last >= 0) next = (last + 1) % COLORS.length;
    localStorage.setItem("login-colors", COLORS[next]);
  } catch {
    // The browser blocks storage, so the random pick stays.
  }
  $("auth").dataset.colors = COLORS[next];
}
changeColors();

export function showLogin(message = "") {
  $("password-dialog").close();
  $("auth").hidden = false;
  $("auth-error").textContent = message;
}

/** Empties the form and goes back from creating an account to logging in. */
export function resetLogin() {
  form.reset();
  form.password.type = "password";
  setRegistering(false);
}

function setRegistering(value) {
  registering = value;
  const action = value ? "Create account" : "Log in";
  $("auth-title").textContent = action;
  $("auth-submit").textContent = action;
  $("auth-toggle").textContent = value ? "Already have an account? Log in" : "New here? Create an account";
  $("auth-hint").hidden = $("auth-name").hidden = !value;
  form.displayName.disabled = !value;
  form.password.minLength = value ? MIN_PASSWORD : 0;
  form.password.autocomplete = value ? "new-password" : "current-password";
  $("auth-reset").hidden = value;
  showMessage();
}

function showMessage(error = "", info = "") {
  $("auth-error").textContent = error;
  $("auth-info").textContent = info;
}

/** Runs one log in action with the buttons locked. app.js opens the tracker when it succeeds. */
async function attempt(action) {
  showMessage();
  const buttons = form.querySelectorAll("button");
  for (const button of buttons) button.disabled = true;
  try {
    await action();
  } catch (error) {
    showMessage(backend.describeError(error));
  } finally {
    for (const button of buttons) button.disabled = false;
  }
}

$("auth-toggle").onclick = () => setRegistering(!registering);
$("show-password").onchange = (event) => {
  form.password.type = event.target.checked ? "text" : "password";
};
$("auth-google").onclick = () => attempt(backend.logInWithGoogle);
form.onsubmit = (event) => {
  event.preventDefault();
  const name = form.displayName.value.trim();
  const email = form.email.value.trim();
  const password = form.password.value;
  if (!registering) return attempt(() => backend.logIn(email, password));
  if (password.length < MIN_PASSWORD) return showMessage(`Use at least ${MIN_PASSWORD} characters for the password.`);
  attempt(() => backend.register(name || email.split("@")[0], email, password));
};
$("auth-reset").onclick = () => {
  if (!form.email.reportValidity()) return;
  attempt(async () => {
    await backend.resetPassword(form.email.value.trim());
    showMessage("", "If that email has an account, a reset link is on its way. Check your spam folder too.");
  });
};

// ---------- Change password ----------

export function openPasswordDialog(email) {
  $("password-form").reset();
  $("password-form").username.value = email;
  $("password-error").textContent = "";
  $("password-dialog").showModal();
}

$("password-cancel").onclick = () => $("password-dialog").close();
$("password-form").onsubmit = async (event) => {
  event.preventDefault();
  const { current, new: next } = event.target;
  $("password-error").textContent = "";
  try {
    await backend.changePassword(current.value, next.value);
    $("password-dialog").close();
    toast("Password changed.");
  } catch (error) {
    $("password-error").textContent = ["auth/invalid-credential", "auth/wrong-password"].includes(error.code)
      ? "Current password is incorrect."
      : backend.describeError(error);
  }
};
