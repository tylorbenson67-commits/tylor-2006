const sampleProducts = [
  {
    id: "product-1",
    name: "Everyday Coffee Grinder",
    description: "A compact grinder for fresh coffee at home.",
    url: "",
    submittedBy: "Review Hotspots sample",
    date: "2026-01-18T00:00:00Z"
  },
  {
    id: "product-2",
    name: "TrailPack Backpack",
    description: "A durable backpack designed for weekend walks and daily commutes.",
    url: "",
    submittedBy: "Review Hotspots sample",
    date: "2026-01-12T00:00:00Z"
  },
  {
    id: "product-3",
    name: "Desklight LED Lamp",
    description: "An adjustable desk lamp with warm and cool lighting modes.",
    url: "",
    submittedBy: "Review Hotspots sample",
    date: "2026-01-05T00:00:00Z"
  }
];

const sampleReviews = [
  {
    id: "sample-1",
    productId: "product-1",
    name: "Maya R.",
    rating: 5,
    title: "Professional from start to finish",
    text: "The grinder is easy to use, consistent, and simple to clean. I would happily recommend it.",
    recommended: true,
    date: "2026-01-18T00:00:00Z"
  },
  {
    id: "sample-2",
    productId: "product-3",
    name: "Daniel K.",
    rating: 5,
    title: "A genuinely useful desk light",
    text: "The light is bright without being harsh, and the adjustable arm makes it easy to position.",
    recommended: true,
    date: "2026-01-12T00:00:00Z"
  },
  {
    id: "sample-3",
    productId: "product-1",
    name: "Priya S.",
    rating: 4,
    title: "Quick and consistent",
    text: "The grind is consistent and the controls are straightforward. It could hold a little more coffee.",
    recommended: true,
    date: "2026-01-05T00:00:00Z"
  },
  {
    id: "sample-4",
    productId: "product-2",
    name: "Marcus T.",
    rating: 5,
    title: "Knowledgeable and reliable",
    text: "The backpack feels sturdy, fits my laptop, and has held up well during daily use.",
    recommended: true,
    date: "2025-12-28T00:00:00Z"
  },
  {
    id: "sample-5",
    productId: "product-2",
    name: "Elena G.",
    rating: 4,
    title: "Comfortable for daily use",
    text: "The straps are comfortable and there is enough space for my essentials. The outside pocket could be larger.",
    recommended: true,
    date: "2025-12-19T00:00:00Z"
  },
  {
    id: "sample-6",
    productId: "product-3",
    name: "Jordan L.",
    rating: 3,
    title: "Good light, slower setup",
    text: "The lamp itself is good quality, but the initial setup took longer than expected.",
    recommended: false,
    date: "2025-12-11T00:00:00Z"
  }
];

const reviewGrid = document.getElementById("reviewGrid");
const productGrid = document.getElementById("productGrid");
const reviewForm = document.getElementById("reviewForm");
const productForm = document.getElementById("productForm");
const reviewText = document.getElementById("reviewText");
const reviewProduct = document.getElementById("reviewProduct");
const reviewProductSuggestions = document.getElementById("productSuggestions");
const formStatus = document.getElementById("formStatus");
const loginStatus = document.getElementById("loginStatus");
const registerStatus = document.getElementById("registerStatus");
const productFormStatus = document.getElementById("productFormStatus");
const serverStatus = document.getElementById("serverStatus");
const emptyState = document.getElementById("emptyState");
const productEmpty = document.getElementById("productEmpty");
const resultsCount = document.getElementById("resultsCount");
const filterButtons = document.querySelectorAll(".filter-button");
const menuButton = document.getElementById("menuButton");
const primaryNav = document.getElementById("primaryNav");
const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("registerForm");
const verifyEmailForm = document.getElementById("verifyEmailForm");
const verifyEmailAddress = document.getElementById("verifyEmailAddress");
const verifyEmailCode = document.getElementById("verifyEmailCode");
const verifyEmailStatus = document.getElementById("verifyEmailStatus");
const verifyEmailSubmit = document.getElementById("verifyEmailSubmit");
const backToRegisterButton = document.getElementById("backToRegisterButton");
const registerSubmit = document.getElementById("registerSubmit");
const logoutButton = document.getElementById("logoutButton");
const authStatus = document.getElementById("authStatus");
const guestAuthForms = document.getElementById("guestAuthForms");
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

let activeFilter = "all";
let products = sampleProducts.map((product) => ({ ...product }));
let reviews = sampleReviews.map((review) => ({ ...review }));
let serverAvailable = false;
let currentUser = null;
let pendingEmail = "";

function escapeHTML(value) {
  return String(value == null ? "" : value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function getInitials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "CM";
  return parts.slice(0, 2).map((part) => part[0].toUpperCase()).join("");
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Recently";
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(date);
}

function getSafeProductUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
  } catch (error) {
    return "";
  }
}

function getSafeImageUrl(value) {
  return typeof value === "string" && /^\/uploads\/[A-Za-z0-9-]+\.(jpg|png|webp)$/i.test(value)
    ? value
    : "";
}

function readPicture(file) {
  if (!file || typeof file === "string" || !file.size) return Promise.resolve("");
  if (!IMAGE_TYPES.includes(file.type)) {
    return Promise.reject(new Error("Picture must be a JPG, PNG, or WebP image."));
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return Promise.reject(new Error("Picture must be 2 MB or smaller."));
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read that picture."));
    reader.readAsDataURL(file);
  });
}

function getProductName(productId) {
  const product = products.find((item) => item.id === productId);
  return product ? product.name : "Community submission";
}

function getReviewProductName(review) {
  return review.productName || getProductName(review.productId);
}

function getProductStats(productId) {
  const productReviews = reviews.filter((review) => review.productId === productId);
  const average = productReviews.length
    ? productReviews.reduce((sum, review) => sum + Number(review.rating), 0) / productReviews.length
    : 0;
  return { average, count: productReviews.length };
}

function createProductCard(product) {
  const card = document.createElement("article");
  const stats = getProductStats(product.id);
  const productUrl = getSafeProductUrl(product.url);
  const imageUrl = getSafeImageUrl(product.image);
  const categoryLabels = { place: "Place", product: "Product", service: "Service", other: "Other" };
  const category = categoryLabels[product.category] || "";
  const link = productUrl
    ? `<a class="product-card-link" href="${escapeHTML(productUrl)}" target="_blank" rel="noopener noreferrer">View link</a>`
    : "";
  const image = imageUrl
    ? `<img class="submission-image" src="${escapeHTML(imageUrl)}" alt="${escapeHTML(product.name)} picture" loading="lazy">`
    : "";
  const badge = category ? `<span class="category-badge">${category}</span>` : "";
  const location = product.location
    ? `<p class="location"><strong>Location:</strong> ${escapeHTML(product.location)}</p>`
    : "";

  card.className = "product-card";
  card.innerHTML = `
    ${image}
    <div class="product-card-title">
      <h3>${escapeHTML(product.name)}</h3>
      ${badge}
    </div>
    <p>${escapeHTML(product.description)}</p>
    ${location}
    <div class="product-card-meta">
      <span>Rating: <strong>${stats.count ? stats.average.toFixed(1) : "No ratings"}</strong></span>
      <span>Reviews: <strong>${stats.count}</strong></span>
    </div>
    ${link}
  `;

  return card;
}

function createReviewCard(review) {
  const card = document.createElement("article");
  const safeName = escapeHTML(review.name);
  const safeProduct = escapeHTML(getReviewProductName(review));
  const safeTitle = escapeHTML(review.title);
  const safeText = escapeHTML(review.text);
  const safeDate = escapeHTML(review.date || new Date().toISOString());
  const imageUrl = getSafeImageUrl(review.image);
  const image = imageUrl
    ? `<img class="submission-image review-image" src="${escapeHTML(imageUrl)}" alt="${escapeHTML(review.title)} picture" loading="lazy">`
    : "";
  const location = review.location
    ? `<p class="location"><strong>Location:</strong> ${escapeHTML(review.location)}</p>`
    : "";
  const rating = Math.min(5, Math.max(1, Number(review.rating) || 1));
  const pips = Array.from({ length: 5 }, (_, index) => {
    return `<span class="${index < rating ? "filled" : ""}"></span>`;
  }).join("");
  const recommendationClass = review.recommended ? "recommendation" : "recommendation not-recommended";
  const recommendationText = review.recommended ? "Recommended" : "Not recommended";

  card.className = "review-card";
  card.innerHTML = `
    <div class="review-card-top">
      <div class="reviewer">
        <div class="avatar" aria-hidden="true">${escapeHTML(getInitials(review.name))}</div>
        <div>
          <h3>${safeName}</h3>
          <p>${safeProduct}</p>
        </div>
      </div>
      <div class="review-rating" aria-label="${rating} out of 5">
        <strong>${rating}.0</strong>
        <span class="rating-pips" aria-hidden="true">${pips}</span>
      </div>
    </div>
    ${image}
    <h4>${safeTitle}</h4>
    <p class="review-text">${safeText}</p>
    ${location}
    <div class="review-meta">
      <span class="${recommendationClass}">${recommendationText}</span>
      <time datetime="${safeDate}">${escapeHTML(formatDate(review.date))}</time>
    </div>
  `;

  return card;
}

function updateSummary() {
  const total = reviews.length;
  const average = total ? reviews.reduce((sum, review) => sum + Number(review.rating), 0) / total : 0;
  const recommended = total ? reviews.filter((review) => review.recommended).length : 0;
  const recommendRate = total ? Math.round((recommended / total) * 100) : 0;

  document.getElementById("averageScore").textContent = total ? average.toFixed(1) : "--";
  document.getElementById("totalReviews").textContent = total;
  document.getElementById("recommendRate").textContent = `${recommendRate}%`;
  document.getElementById("scoreFill").style.width = `${(average / 5) * 100}%`;
  document.getElementById("scoreLabel").textContent = total
    ? "Based on feedback from the community"
    : "Be the first to share an experience";
}

function renderProducts() {
  productGrid.replaceChildren(...products.map(createProductCard));
  productEmpty.hidden = products.length > 0;
}

function populateProductSuggestions() {
  reviewProductSuggestions.replaceChildren();

  products.forEach((product) => {
    const option = document.createElement("option");
    option.value = product.name;
    reviewProductSuggestions.appendChild(option);
  });
}

function renderReviews() {
  const filteredReviews = activeFilter === "all"
    ? reviews
    : reviews.filter((review) => Number(review.rating) === Number(activeFilter));

  reviewGrid.replaceChildren(...filteredReviews.map(createReviewCard));
  emptyState.hidden = filteredReviews.length > 0;
  resultsCount.textContent = `Showing ${filteredReviews.length} of ${reviews.length} reviews`;
  updateSummary();
}

function setActiveFilter(filter) {
  activeFilter = filter;
  filterButtons.forEach((button) => {
    const isActive = button.dataset.filter === filter;
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });
  renderReviews();
}

function setFormStatus(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle("error", isError);
}

function updateAuthUI() {
  if (currentUser) {
    authStatus.textContent = `Logged in as @${currentUser.username}. You can post things and reviews.`;
    guestAuthForms.hidden = true;
    logoutButton.hidden = false;
  } else {
    authStatus.textContent = "Browsing as guest. Log in or create an account to post.";
    guestAuthForms.hidden = false;
    logoutButton.hidden = true;
  }
}

function requireAuth(statusElement) {
  if (currentUser) return true;
  setFormStatus(statusElement, "Log in or create an account to post.", true);
  document.getElementById("account").scrollIntoView();
  return false;
}

function resetRegistrationFlow() {
  pendingEmail = "";
  registerForm.reset();
  verifyEmailForm.reset();
  registerForm.hidden = false;
  verifyEmailForm.hidden = true;
  verifyEmailStatus.textContent = "";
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

async function loadSharedData() {
  try {
    const data = await requestJson("api/state", { headers: { Accept: "application/json" } });
    if (!Array.isArray(data.products) || !Array.isArray(data.reviews)) {
      throw new Error("The server returned invalid community data.");
    }
    products = data.products;
    reviews = data.reviews;
    currentUser = data.user || null;
    serverAvailable = true;
    serverStatus.textContent = "Shared community data is online.";
    serverStatus.classList.remove("error");
  } catch (error) {
    serverAvailable = false;
    currentUser = null;
    serverStatus.textContent = "Shared server unavailable. Showing demo content. Run server.ps1 to enable posting.";
    serverStatus.classList.add("error");
  }

  populateProductSuggestions();
  renderProducts();
  renderReviews();
  updateAuthUI();
}

filterButtons.forEach((button) => {
  button.addEventListener("click", () => setActiveFilter(button.dataset.filter));
});

reviewText.addEventListener("input", () => {
  document.getElementById("characterCount").textContent = `${reviewText.value.length} / 500`;
});

productForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!serverAvailable) {
    setFormStatus(productFormStatus, "Start the shared server before posting.", true);
    return;
  }
  if (!requireAuth(productFormStatus)) return;

  const formData = new FormData(productForm);
  let picture;
  try {
    picture = await readPicture(formData.get("picture"));
  } catch (error) {
    setFormStatus(productFormStatus, error.message, true);
    return;
  }
  const newProduct = {
    name: String(formData.get("name") || "").trim(),
    description: String(formData.get("description") || "").trim(),
    url: String(formData.get("url") || "").trim(),
    category: String(formData.get("category") || "other"),
    location: String(formData.get("location") || "").trim(),
    image: picture
  };

  if (!newProduct.name || !newProduct.description) {
    setFormStatus(productFormStatus, "Name and description are required.", true);
    return;
  }

  const submitButton = document.getElementById("productSubmit");
  submitButton.disabled = true;
  setFormStatus(productFormStatus, "Posting...");

  try {
    const data = await requestJson("api/products", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newProduct)
    });
    products.unshift(data.product);
    productForm.reset();
    populateProductSuggestions();
    renderProducts();
    setFormStatus(productFormStatus, "Thanks! It is now shared with the community.");
  } catch (error) {
    setFormStatus(productFormStatus, error.message, true);
  } finally {
    submitButton.disabled = false;
  }
});

reviewForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!serverAvailable) {
    setFormStatus(formStatus, "Start the shared server before posting a review.", true);
    return;
  }
  if (!requireAuth(formStatus)) return;

  const formData = new FormData(reviewForm);
  let picture;
  try {
    picture = await readPicture(formData.get("picture"));
  } catch (error) {
    setFormStatus(formStatus, error.message, true);
    return;
  }
  const newReview = {
    productName: String(formData.get("productName") || "").trim(),
    rating: Number(formData.get("rating")),
    title: String(formData.get("title") || "").trim(),
    text: String(formData.get("text") || "").trim(),
    location: String(formData.get("location") || "").trim(),
    recommended: formData.get("recommended") === "on",
    image: picture
  };

  if (!newReview.productName || !newReview.title || newReview.text.length < 20 || !newReview.rating) {
    setFormStatus(formStatus, "Please complete all required fields. Your review must be at least 20 characters.", true);
    return;
  }

  const submitButton = document.getElementById("reviewSubmit");
  submitButton.disabled = true;
  setFormStatus(formStatus, "Posting review...");

  try {
    const data = await requestJson("api/reviews", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newReview)
    });
    reviews.unshift(data.review);
    reviewForm.reset();
    document.getElementById("characterCount").textContent = "0 / 500";
    populateProductSuggestions();
    renderProducts();
    renderReviews();
    setFormStatus(formStatus, "Thanks! Your review is now shared with the community.");
  } catch (error) {
    setFormStatus(formStatus, error.message, true);
  } finally {
    submitButton.disabled = false;
  }
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(loginForm);
  setFormStatus(loginStatus, "Logging in...");

  try {
    const data = await requestJson("api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: String(formData.get("username") || "").trim(),
        password: String(formData.get("password") || "")
      })
    });
    currentUser = data.user;
    await loadSharedData();
    loginForm.reset();
    setFormStatus(loginStatus, "Logged in successfully.");
  } catch (error) {
    setFormStatus(loginStatus, error.message, true);
  }
});

if (registerForm && verifyEmailForm) {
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
    const data = await requestJson("api/auth/register", {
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
    const data = await requestJson("api/auth/verify-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: pendingEmail, code })
    });
    currentUser = data.user;
    await loadSharedData();
    resetRegistrationFlow();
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
}

logoutButton.addEventListener("click", async () => {
  try {
    await requestJson("api/auth/logout", { method: "POST" });
    currentUser = null;
    await loadSharedData();
    if (registerForm && verifyEmailForm) resetRegistrationFlow();
  } catch (error) {
    setFormStatus(authStatus, error.message, true);
  }
});

menuButton.addEventListener("click", () => {
  const isOpen = primaryNav.classList.toggle("active");
  menuButton.setAttribute("aria-expanded", String(isOpen));
});

primaryNav.querySelectorAll("a").forEach((link) => {
  link.addEventListener("click", () => {
    primaryNav.classList.remove("active");
    menuButton.setAttribute("aria-expanded", "false");
  });
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    primaryNav.classList.remove("active");
    menuButton.setAttribute("aria-expanded", "false");
  }
});

document.getElementById("currentYear").textContent = new Date().getFullYear();
populateProductSuggestions();
renderProducts();
renderReviews();
updateAuthUI();
loadSharedData();
