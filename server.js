const http = require("http");
const fs = require("fs");
const path = require("path");
const { randomUUID, randomBytes, pbkdf2Sync, timingSafeEqual, randomInt, createHash } = require("crypto");

const ROOT = __dirname;
const DATA_FILE = path.resolve(ROOT, process.env.DATA_FILE || "data/store.json");
const USERS_FILE = path.join(path.dirname(DATA_FILE), "users.json");
const SEED_FILE = path.join(ROOT, "data", "seed.json");
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const SESSION_COOKIE = "reviewhotspot_session";
const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
const UPLOAD_DIR = path.join(path.dirname(DATA_FILE), "uploads");
const IMAGE_EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp"
};
const VERIFICATION_DURATION_MS = 15 * 60 * 1000;
const pendingRegistrations = new Map();
let mailTransporter;

const staticFiles = {
  "/": { file: "index.html", type: "text/html; charset=utf-8" },
  "/index.html": { file: "index.html", type: "text/html; charset=utf-8" },
  "/style.css": { file: "style.css", type: "text/css; charset=utf-8" },
  "/script.js": { file: "script.js", type: "application/javascript; charset=utf-8" },
  "/register.html": { file: "register.html", type: "text/html; charset=utf-8" },
  "/register.js": { file: "register.js", type: "application/javascript; charset=utf-8" }
};

let mutationQueue = Promise.resolve();
let userMutationQueue = Promise.resolve();
const sessions = new Map();

function initializeStore() {
  if (fs.existsSync(DATA_FILE)) return;
  const seed = JSON.parse(fs.readFileSync(SEED_FILE, "utf8"));
  saveStore(seed);
}

function readStore() {
  const store = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  return {
    products: Array.isArray(store.products) ? store.products : [],
    reviews: Array.isArray(store.reviews) ? store.reviews : []
  };
}

function saveStore(store) {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const temporaryFile = `${DATA_FILE}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify(store, null, 2), "utf8");
  fs.renameSync(temporaryFile, DATA_FILE);
}

function initializeUsers() {
  if (fs.existsSync(USERS_FILE)) return;
  fs.mkdirSync(path.dirname(USERS_FILE), { recursive: true });
  fs.writeFileSync(USERS_FILE, "[]", "utf8");
}

function readUsers() {
  initializeUsers();
  const content = fs.readFileSync(USERS_FILE, "utf8").trim();
  if (!content) return [];
  const users = JSON.parse(content);
  return Array.isArray(users) ? users : [];
}

function saveUsers(users) {
  fs.mkdirSync(path.dirname(USERS_FILE), { recursive: true });
  const temporaryFile = `${USERS_FILE}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify(users, null, 2), "utf8");
  fs.renameSync(temporaryFile, USERS_FILE);
}

function sendJson(response, statusCode, body) {
  const bytes = Buffer.from(JSON.stringify(body), "utf8");
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": bytes.length
  });
  response.end(bytes);
}

function sendError(response, statusCode, message) {
  sendJson(response, statusCode, { error: message });
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    let tooLarge = false;

    request.on("data", (chunk) => {
      body += chunk;
      if (Buffer.byteLength(body, "utf8") > MAX_BODY_BYTES) tooLarge = true;
    });
    request.on("end", () => {
      if (tooLarge) {
        reject(new Error("Request body is too large."));
        return;
      }
      try {
        const payload = JSON.parse(body);
        if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
          throw new Error("Invalid JSON body.");
        }
        resolve(payload);
      } catch (error) {
        reject(new Error("Invalid JSON body."));
      }
    });
    request.on("error", reject);
  });
}

function cleanText(value) {
  return value == null ? "" : String(value).trim();
}

function normalizeEmail(value) {
  return cleanText(value).toLowerCase();
}

function isEmail(value) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isAdult(birthDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const birth = new Date(Date.UTC(year, month - 1, day));
  if (birth.getUTCFullYear() !== year || birth.getUTCMonth() !== month - 1 || birth.getUTCDate() !== day) {
    return false;
  }

  const now = new Date();
  const eighteenthYear = year + 18;
  if (now.getUTCFullYear() !== eighteenthYear) return now.getUTCFullYear() > eighteenthYear;
  if (now.getUTCMonth() !== birth.getUTCMonth()) return now.getUTCMonth() > birth.getUTCMonth();
  return now.getUTCDate() >= birth.getUTCDate();
}

function hashVerificationCode(email, code, salt) {
  return createHash("sha256").update(`${salt}:${email}:${code}`).digest();
}

function getPendingRegistration(email) {
  const pending = pendingRegistrations.get(email);
  if (!pending) return null;
  if (pending.expiresAt < Date.now()) {
    pendingRegistrations.delete(email);
    return null;
  }
  return pending;
}

function getMailTransporter() {
  if (!process.env.SMTP_PASS) {
    throw new Error("Email verification is not configured. Set SMTP_PASS.");
  }
  if (!mailTransporter) {
    const nodemailer = require("nodemailer");
    mailTransporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === "true",
      auth: { user: process.env.SMTP_USER || "reviewshotspots@gmail.com", pass: process.env.SMTP_PASS }
    });
  }
  return mailTransporter;
}

async function sendVerificationEmail(email, code, username) {
  await getMailTransporter().sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER || "reviewshotspots@gmail.com",
    to: email,
    subject: "Verify your Review Hotspots email",
    text: `Hi ${username},\n\nYour Review Hotspots verification code is ${code}. It expires in 15 minutes.\n`
  });
}

function isHttpUrl(value) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch (error) {
    return false;
  }
}

function parseImage(value) {
  if (!value) return { data: null, extension: "" };

  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(value);
  if (!match) return { error: "Picture must be a JPG, PNG, or WebP image." };

  const data = Buffer.from(match[2], "base64");
  if (!data.length || data.length > MAX_IMAGE_BYTES) {
    return { error: "Picture must be 2 MB or smaller." };
  }

  return { data, extension: IMAGE_EXTENSIONS[match[1].toLowerCase()] };
}

function saveImage(image) {
  if (!image.data) return "";

  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const filename = `image-${randomUUID()}.${image.extension}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, filename), image.data);
  return `/uploads/${filename}`;
}

function publicUser(user) {
  if (!user) return null;
  return { id: user.id, username: user.username };
}

function getSessionToken(request) {
  const header = request.headers.cookie || "";
  for (const part of header.split(";")) {
    const pair = part.trim().split("=");
    if (pair[0] === SESSION_COOKIE && pair.length > 1) return pair.slice(1).join("=");
  }
  return null;
}

function getCurrentUser(request) {
  const token = getSessionToken(request);
  if (!token || !sessions.has(token)) return null;
  const session = sessions.get(token);
  if (session.expiresAt < Date.now()) {
    sessions.delete(token);
    return null;
  }
  const user = readUsers().find((item) => item.id === session.userId);
  return publicUser(user);
}

function newSession(request, response, user) {
  const oldToken = getSessionToken(request);
  if (oldToken) sessions.delete(oldToken);
  const token = randomBytes(32).toString("base64url");
  sessions.set(token, { userId: user.id, expiresAt: Date.now() + SESSION_DURATION_MS });
  let cookie = `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`;
  const forwardedProtocol = String(request.headers["x-forwarded-proto"] || "").split(",")[0].trim();
  if (request.socket.encrypted || forwardedProtocol === "https") cookie += "; Secure";
  response.setHeader("Set-Cookie", cookie);
}

function clearSession(request, response) {
  const token = getSessionToken(request);
  if (token) sessions.delete(token);
  response.setHeader("Set-Cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function verifyPassword(user, password) {
  try {
    const salt = Buffer.from(user.passwordSalt, "base64");
    const expected = Buffer.from(user.passwordHash, "base64");
    const actual = pbkdf2Sync(password, salt, user.iterations, expected.length, "sha1");
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch (error) {
    return false;
  }
}

function validateRegistration(payload, users) {
  const username = cleanText(payload.username);
  const password = payload.password == null ? "" : String(payload.password);
  const email = normalizeEmail(payload.email);
  const birthDate = cleanText(payload.birthDate);

  if (username.length < 3 || username.length > 30 || !/^[A-Za-z0-9._-]+$/.test(username)) {
    return { error: { status: 400, message: "Username must be 3-30 characters using letters, numbers, dots, dashes, or underscores." } };
  }
  if (password.length < 8 || password.length > 128 || !/[A-Z]|[^A-Za-z0-9\s]/.test(password)) {
    return { error: { status: 400, message: "Password must be 8-128 characters and include a capital letter or symbol." } };
  }
  if (!isEmail(email)) {
    return { error: { status: 400, message: "Enter a valid email address." } };
  }
  if (!isAdult(birthDate)) {
    return { error: { status: 400, message: "You must be 18 or older to create an account." } };
  }
  if (users.some((user) => user.username.toLowerCase() === username.toLowerCase())) {
    return { error: { status: 409, message: "That username is already taken." } };
  }
  if (users.some((user) => normalizeEmail(user.email) === email)) {
    return { error: { status: 409, message: "That email address is already registered." } };
  }

  const salt = randomBytes(16);
  const hash = pbkdf2Sync(password, salt, 100000, 32, "sha1");
  return {
    user: {
      id: `user-${randomUUID()}`,
      username,
      email,
      emailVerified: false,
      ageVerified: true,
      passwordSalt: salt.toString("base64"),
      passwordHash: hash.toString("base64"),
      iterations: 100000,
      createdAt: new Date().toISOString()
    }
  };
}

function authenticateUser(payload, users) {
  const username = cleanText(payload.username);
  const password = payload.password == null ? "" : String(payload.password);
  const user = users.find((item) => item.username.toLowerCase() === username.toLowerCase());
  if (!user || !verifyPassword(user, password)) {
    return { error: { status: 401, message: "Invalid username or password." } };
  }
  return { user };
}

async function validateProduct(payload, store, user) {
  const product = {
    name: cleanText(payload.name),
    description: cleanText(payload.description),
    url: cleanText(payload.url),
    category: cleanText(payload.category) || "other",
    location: cleanText(payload.location),
    submittedBy: user.username,
    image: ""
  };
  const image = parseImage(cleanText(payload.image));

  if (!product.name || product.name.length > 100) {
    return { error: { status: 400, message: "Name is required and must be 100 characters or fewer." } };
  }
  if (!product.description || product.description.length > 500) {
    return { error: { status: 400, message: "Description is required and must be 500 characters or fewer." } };
  }
  if (!isHttpUrl(product.url) || product.url.length > 200) {
    return { error: { status: 400, message: "Link must be a valid http or https address." } };
  }
  if (!["place", "product", "service", "other"].includes(product.category)) {
    return { error: { status: 400, message: "Choose a valid submission type." } };
  }
  if (product.location.length > 200) {
    return { error: { status: 400, message: "Location must be 200 characters or fewer." } };
  }
  if (image.error) {
    return { error: { status: 400, message: image.error } };
  }
  if (store.products.some((item) => String(item.name).toLowerCase() === product.name.toLowerCase())) {
    return { error: { status: 409, message: "Something with this name already exists." } };
  }

  product.image = saveImage(image);
  return {
    product: {
      id: `product-${randomUUID()}`,
      ...product,
      date: new Date().toISOString()
    }
  };
}

async function validateReview(payload, store, user) {
  const productId = cleanText(payload.productId);
  const requestedProductName = cleanText(payload.productName);
  const product = productId
    ? store.products.find((item) => item.id === productId)
    : store.products.find((item) => String(item.name).toLowerCase() === requestedProductName.toLowerCase());
  const productName = product ? product.name : requestedProductName;
  const review = {
    productId: product ? product.id : "",
    productName,
    name: user.username,
    rating: Number(payload.rating),
    title: cleanText(payload.title),
    text: cleanText(payload.text),
    location: cleanText(payload.location),
    recommended: payload.recommended === true || payload.recommended === "true" || payload.recommended === "on",
    image: ""
  };
  const image = parseImage(cleanText(payload.image));

  if (!Number.isInteger(review.rating) || review.rating < 1 || review.rating > 5) {
    return { error: { status: 400, message: "Rating must be a whole number from 1 to 5." } };
  }
  if (productId && !product) {
    return { error: { status: 400, message: "Choose a valid product to review." } };
  }
  if (!review.productName || review.productName.length > 100) {
    return { error: { status: 400, message: "Product or service name is required and must be 100 characters or fewer." } };
  }
  if (!review.title || review.title.length > 80) {
    return { error: { status: 400, message: "Review headline is required and must be 80 characters or fewer." } };
  }
  if (review.text.length < 20 || review.text.length > 500) {
    return { error: { status: 400, message: "Review must be between 20 and 500 characters." } };
  }
  if (review.location.length > 200) {
    return { error: { status: 400, message: "Location must be 200 characters or fewer." } };
  }
  if (image.error) {
    return { error: { status: 400, message: image.error } };
  }

  review.image = saveImage(image);
  return {
    review: {
      id: `review-${randomUUID()}`,
      ...review,
      date: new Date().toISOString()
    }
  };
}

function mutateStore(mutator) {
  const operation = mutationQueue.then(async () => {
    const store = readStore();
    const outcome = await mutator(store);
    if (!outcome.error) saveStore(store);
    return outcome;
  });
  mutationQueue = operation.catch(() => {});
  return operation;
}

function mutateUsers(mutator) {
  const operation = userMutationQueue.then(() => {
    const users = readUsers();
    const outcome = mutator(users);
    if (!outcome.error) saveUsers(users);
    return outcome;
  });
  userMutationQueue = operation.catch(() => {});
  return operation;
}

function sendUpload(response, filename) {
  const filePath = path.join(UPLOAD_DIR, filename);
  if (!fs.existsSync(filePath)) {
    sendError(response, 404, "Not found.");
    return;
  }

  const extension = path.extname(filename).slice(1).toLowerCase();
  const contentType = extension === "jpg" ? "image/jpeg" : `image/${extension}`;
  const bytes = fs.readFileSync(filePath);
  response.writeHead(200, {
    "Content-Type": contentType,
    "Content-Length": bytes.length,
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(bytes);
}

function sendStaticFile(response, requestPath) {
  const file = staticFiles[requestPath];
  if (!file) {
    sendError(response, 404, "Not found.");
    return;
  }

  const bytes = fs.readFileSync(path.join(ROOT, file.file));
  response.writeHead(200, {
    "Content-Type": file.type,
    "Content-Length": bytes.length
  });
  response.end(bytes);
}

async function handleRequest(request, response) {
  const url = new URL(request.url, "http://localhost");
  const method = (request.method || "GET").toUpperCase();

  try {
    if (url.pathname === "/api/auth/register" && method === "POST") {
      const payload = await readJsonBody(request);
      const outcome = validateRegistration(payload, readUsers());
      if (outcome.error) {
        sendError(response, outcome.error.status, outcome.error.message);
        return;
      }

      const email = normalizeEmail(payload.email);
      if (getPendingRegistration(email)) {
        sendError(response, 409, "A verification is already pending for that email address.");
        return;
      }

      const code = String(randomInt(0, 1000000)).padStart(6, "0");
      const salt = randomBytes(16).toString("hex");
      pendingRegistrations.set(email, {
        user: outcome.user,
        codeHash: hashVerificationCode(email, code, salt),
        salt,
        expiresAt: Date.now() + VERIFICATION_DURATION_MS
      });

      try {
        await sendVerificationEmail(email, code, outcome.user.username);
      } catch (error) {
        pendingRegistrations.delete(email);
        sendError(response, 502, `Could not send verification email: ${error.message}`);
        return;
      }

      sendJson(response, 200, { pending: true, email });
      return;
    }

    if (url.pathname === "/api/auth/verify-email" && method === "POST") {
      const payload = await readJsonBody(request);
      const email = normalizeEmail(payload.email);
      const code = cleanText(payload.code);
      const pending = getPendingRegistration(email);
      if (!pending) {
        sendError(response, 400, "Verification is invalid or has expired. Please register again.");
        return;
      }

      const actualHash = hashVerificationCode(email, code, pending.salt);
      const expectedHash = pending.codeHash;
      if (actualHash.length !== expectedHash.length || !timingSafeEqual(actualHash, expectedHash)) {
        sendError(response, 400, "Invalid verification code.");
        return;
      }

      const outcome = await mutateUsers((users) => {
        if (users.some((user) => user.username.toLowerCase() === pending.user.username.toLowerCase())) {
          return { error: { status: 409, message: "That username is already taken." } };
        }
        if (users.some((user) => normalizeEmail(user.email) === email)) {
          return { error: { status: 409, message: "That email address is already registered." } };
        }
        pending.user.emailVerified = true;
        users.push(pending.user);
        return { user: pending.user };
      });
      if (outcome.error) {
        sendError(response, outcome.error.status, outcome.error.message);
        return;
      }

      pendingRegistrations.delete(email);
      newSession(request, response, outcome.user);
      sendJson(response, 200, { user: publicUser(outcome.user) });
      return;
    }

    if (url.pathname === "/api/auth/login" && method === "POST") {
      const payload = await readJsonBody(request);
      const outcome = authenticateUser(payload, readUsers());
      if (outcome.error) {
        sendError(response, outcome.error.status, outcome.error.message);
        return;
      }
      newSession(request, response, outcome.user);
      sendJson(response, 200, { user: publicUser(outcome.user) });
      return;
    }

    if (url.pathname === "/api/auth/logout" && method === "POST") {
      clearSession(request, response);
      sendJson(response, 200, { success: true });
      return;
    }

    if (url.pathname === "/api/auth/me" && method === "GET") {
      sendJson(response, 200, { user: getCurrentUser(request) });
      return;
    }

    if (url.pathname.startsWith("/api/auth/")) {
      sendError(response, 404, "Auth endpoint not found.");
      return;
    }

    if (url.pathname === "/api/state" && method === "GET") {
      const store = readStore();
      sendJson(response, 200, { ...store, user: getCurrentUser(request) });
      return;
    }

    if (url.pathname === "/api/products") {
      if (method === "GET") {
        sendJson(response, 200, { products: readStore().products });
        return;
      }
      if (method === "POST") {
        const user = getCurrentUser(request);
        if (!user) {
          sendError(response, 401, "You must log in to post a product.");
          return;
        }
        const payload = await readJsonBody(request);
        const outcome = await mutateStore((store) => validateProduct(payload, store, user));
        if (outcome.error) {
          sendError(response, outcome.error.status, outcome.error.message);
          return;
        }
        sendJson(response, 201, { product: outcome.product });
        return;
      }
      sendError(response, 405, "Method not allowed.");
      return;
    }

    if (url.pathname === "/api/reviews") {
      if (method === "GET") {
        sendJson(response, 200, { reviews: readStore().reviews });
        return;
      }
      if (method === "POST") {
        const user = getCurrentUser(request);
        if (!user) {
          sendError(response, 401, "You must log in to post a review.");
          return;
        }
        const payload = await readJsonBody(request);
        const outcome = await mutateStore((store) => validateReview(payload, store, user));
        if (outcome.error) {
          sendError(response, outcome.error.status, outcome.error.message);
          return;
        }
        sendJson(response, 201, { review: outcome.review });
        return;
      }
      sendError(response, 405, "Method not allowed.");
      return;
    }

    if (url.pathname.startsWith("/api/")) {
      sendError(response, 404, "API endpoint not found.");
      return;
    }

    const uploadMatch = url.pathname.match(/^\/uploads\/([A-Za-z0-9-]+\.(?:jpg|png|webp))$/i);
    if (uploadMatch) {
      if (method !== "GET") {
        sendError(response, 405, "Method not allowed.");
        return;
      }
      sendUpload(response, uploadMatch[1]);
      return;
    }

    if (method !== "GET") {
      sendError(response, 405, "Method not allowed.");
      return;
    }

    sendStaticFile(response, url.pathname);
  } catch (error) {
    if (!response.headersSent) {
      sendError(response, 400, error.message || "Request failed.");
    } else {
      response.end();
    }
  }
}

function startServer() {
  initializeStore();
  initializeUsers();
  const port = Number(process.env.PORT || 8080);
  const server = http.createServer((request, response) => {
    handleRequest(request, response);
  });
  server.listen(port, () => {
    console.log(`Review Hotspots is running on port ${port}`);
    console.log(`Shared data file: ${DATA_FILE}`);
  });
  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = { handleRequest, initializeStore, initializeUsers, readStore, startServer };
