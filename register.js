const registerForm = document.getElementById("registerForm");
const verifyEmailForm = document.getElementById("verifyEmailForm");
const verifyEmailAddress = document.getElementById("verifyEmailAddress");
const verifyEmailCode = document.getElementById("verifyEmailCode");
const verifyEmailStatus = document.getElementById("verifyEmailStatus");
const verifyEmailSubmit = document.getElementById("verifyEmailSubmit");
const backToRegisterButton = document.getElementById("backToRegisterButton");
const registerSubmit = document.getElementById("registerSubmit");
const registerStatus = document.getElementById("registerStatus");

let pendingEmail = "";

function setFormStatus(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle("error", isError);
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  let data = {};
  try {
    data = await response.json();
  } catch (error) {
  }
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}

registerForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(registerForm);
  const password = String(formData.get("password") || "");
  if (password.length < 8 || password.length > 128 || !/[A-Z]|[^A-Za-z0-9\s]/.test(password)) {
    setFormStatus(registerStatus, "Password must be 8-128 characters and include a capital letter or symbol.", true);
    return;
  }

  setFormStatus(registerStatus, "Sending verification email...");
  registerSubmit.disabled = true;
  try {
    const data = await requestJson("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: String(formData.get("username") || "").trim(),
        password,
        email: String(formData.get("email") || "").trim(),
        birthDate: String(formData.get("birthDate") || "")
      })
    });
    pendingEmail = data.email;
    verifyEmailAddress.textContent = data.email;
    registerForm.hidden = true;
    verifyEmailForm.hidden = false;
    setFormStatus(verifyEmailStatus, "We sent a 6-digit verification code. It expires in 15 minutes.");
    verifyEmailCode.focus();
  } catch (error) {
    setFormStatus(registerStatus, error.message, true);
  } finally {
    registerSubmit.disabled = false;
  }
});

verifyEmailForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!pendingEmail) {
    setFormStatus(verifyEmailStatus, "Please register again.", true);
    return;
  }

  const code = verifyEmailCode.value.trim();
  if (!/^\d{6}$/.test(code)) {
    setFormStatus(verifyEmailStatus, "Enter the 6-digit code from your email.", true);
    return;
  }

  verifyEmailSubmit.disabled = true;
  setFormStatus(verifyEmailStatus, "Verifying...");
  try {
    await requestJson("/api/auth/verify-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: pendingEmail, code })
    });
    window.location.href = "index.html#account";
  } catch (error) {
    setFormStatus(verifyEmailStatus, error.message, true);
  } finally {
    verifyEmailSubmit.disabled = false;
  }
});

backToRegisterButton.addEventListener("click", () => {
  verifyEmailForm.hidden = true;
  registerForm.hidden = false;
  pendingEmail = "";
  verifyEmailStatus.textContent = "";
});

document.getElementById("currentYear").textContent = new Date().getFullYear();
