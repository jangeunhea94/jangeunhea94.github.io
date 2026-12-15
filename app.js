import { createConfiguredService } from "./supabase.js";

// HTML/CSS 화면 로직은 서비스와 분리해 같은 화면으로 테스트합니다.
export function createBookstoreApp(api, configurationError = null, document = globalThis.document) {
let currentUser = null;
let sessionExpiresAt = 0;
let signupInProgress = false;
let authRevision = 0;
let unsubscribeAuth = null;
let disposed = false;
const wonFormatter = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 0 });
const coverColors = ["green", "ochre", "blue", "rose", "ivory", "slate"];
let searchTimer = null;
let activeRequestController = null;
let searchVersion = 0;
const pendingOrderBooks = new Set();
let myOrdersOwnerId = null;
let myOrdersController = null;
let myOrdersVersion = 0;
const orderDateFormatter = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hour12: false
});

const bookList = document.querySelector("#book-list");
const bookTemplate = document.querySelector("#book-card-template");
const searchInput = document.querySelector("#book-search");
const searchStatus = document.querySelector("#search-status");
const resetSearchButton = document.querySelector("#reset-search");
const emptySearch = document.querySelector("#empty-search");
const emptyBooks = document.querySelector("#empty-books");
const booksError = document.querySelector("#books-error");
const errorMessage = document.querySelector("#books-error-message");
const errorServer = document.querySelector("#books-error-server");
const orderMessage = document.querySelector("#order-message");
const myOrdersList = document.querySelector("#my-orders-list");
const myOrdersStatus = document.querySelector("#my-orders-status");
const myOrdersError = document.querySelector("#my-orders-error");
const myOrdersEmpty = document.querySelector("#my-orders-empty");
const myOrdersRefresh = document.querySelector("#refresh-my-orders");
const myOrderTemplate = document.querySelector("#my-order-template");

function getAPI() {
  if (!api) throw configurationError;
  return api;
}

function bookTitle(book) {
  return typeof book.title === "string" && book.title.trim() ? book.title : "제목 정보 없음";
}

function renderBooks(books, keyword = "") {
  const cards = document.createDocumentFragment();

  books.forEach((book, index) => {
    const card = bookTemplate.content.cloneNode(true);
    const cardElement = card.querySelector(".book-card");
    cardElement.dataset.bookId = book.id;
    cardElement.dataset.orderAvailable = String(isOrderableBook(book));
    card.querySelector(".book-cover-wrap").classList.add(`cover-${coverColors[index % coverColors.length]}`);
    // 서버 문자열은 innerHTML 대신 textContent로 넣어 HTML 실행을 막습니다.
    card.querySelector(".cover-title").textContent = bookTitle(book);
    card.querySelector(".book-title").textContent = bookTitle(book);
    card.querySelector(".book-author").textContent =
      typeof book.author === "string" && book.author.trim() ? book.author : "저자 정보 없음";
    card.querySelector(".book-price").textContent =
      typeof book.price === "number" && Number.isFinite(book.price) && book.price >= 0
        ? `${wonFormatter.format(book.price)}원`
        : "가격 정보 없음";
    const quantityInput = card.querySelector(".order-quantity");
    quantityInput.id = `order-quantity-${index}`;
    card.querySelector(".quantity-label").htmlFor = quantityInput.id;
    card.querySelector(".order-button").setAttribute("aria-label", `${bookTitle(book)} 모의 주문`);
    card.querySelector(".order-help").textContent = isOrderableBook(book)
      ? "실제 결제·배송 없음"
      : "도서 정보가 없어 주문할 수 없습니다.";
    card.querySelector(".order-form").addEventListener("submit", (event) => {
      event.preventDefault();
      return placeMockOrder(book, quantityInput);
    });
    cards.append(card);
  });

  bookList.replaceChildren(cards);
  updateOrderControls();
  searchStatus.textContent = keyword
    ? `“${keyword}” 검색 결과 ${books.length}권`
    : `전체 ${books.length}권의 도서`;
  resetSearchButton.hidden = keyword === "";
  emptyBooks.hidden = keyword !== "" || books.length > 0;
  emptySearch.hidden = keyword === "" || books.length > 0;
}

function isOrderableBook(book) {
  return typeof book.id === "string" && book.id.length > 0 &&
    typeof book.title === "string" && book.title.trim().length > 0 &&
    typeof book.price === "number" && Number.isInteger(book.price) && book.price >= 0 && book.price <= 2147483647;
}

function showOrderMessage(message, isError = false) {
  orderMessage.textContent = message;
  orderMessage.classList.toggle("is-error", isError);
  orderMessage.hidden = !message;
}

function updateOrderControls() {
  document.querySelectorAll(".book-card").forEach((card) => {
    const pending = pendingOrderBooks.has(card.dataset.bookId);
    const unavailable = card.dataset.orderAvailable !== "true";
    card.querySelector(".order-button").disabled = pending || unavailable;
    card.querySelector(".order-button").textContent = pending ? "주문 처리 중…" : "모의 주문";
    card.querySelector(".order-quantity").disabled = pending || unavailable;
    card.querySelector(".order-form").setAttribute("aria-busy", String(pending));
  });
}

function dataErrorMessage(error) {
  if (error.code === "configuration") return error.message;
  if (error.code === "orders_rule_mismatch") return "주문 접근 권한 설정을 확인해야 합니다. 강사에게 orders의 RLS 정책 확인을 요청해 주세요.";
  if (error.code === "session_changed" || Number(error.status) === 401) return "로그인 상태가 변경되었거나 만료되었습니다. 다시 로그인해 주세요.";
  if (error.code === "invalid_quantity") return "수량은 1 이상 2,147,483,647 이하의 정수로 입력해 주세요.";
  if (error.code === "invalid_book" || error.code === "23503") return "도서 또는 회원 정보를 확인할 수 없습니다. 목록을 새로고침하고 다시 로그인해 주세요.";
  if (error.code === "42501" || Number(error.status) === 403) return "접근 권한이 없거나 도서 정보가 변경되었습니다. 목록을 새로고침해 주세요. 계속 실패하면 강사에게 Supabase RLS 정책 확인을 요청해 주세요.";
  if (["PGRST205", "42P01", "42703"].includes(error.code) || Number(error.status) === 404) return "데이터 구조를 확인할 수 없습니다. 강사에게 Supabase 테이블과 필드 설정을 확인해 주세요.";
  if (["23514", "23502", "22003"].includes(error.code)) return "주문 수량이나 도서 정보가 저장 조건에 맞지 않습니다. 입력값과 도서 정보를 확인해 주세요.";
  if (Number(error.status) === 429) return "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.";
  if (Number(error.status) >= 500) return "서버 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.";
  return "서버에 연결하지 못했거나 응답이 지연되고 있습니다. 네트워크 연결과 Supabase 설정을 확인해 주세요.";
}

function orderErrorMessage(error) {
  if (!error.code && !(Number(error.status) >= 400 && Number(error.status) < 500)) {
    return "주문 결과를 확인하지 못했습니다. 저장되었을 수도 있으니 내 주문 목록을 새로고침해 확인한 뒤 다시 시도해 주세요.";
  }
  return dataErrorMessage(error);
}

async function placeMockOrder(book, quantityInput) {
  if (pendingOrderBooks.has(book.id)) return;
  if (authChecking || authBusy) {
    showOrderMessage("로그인 정보를 확인하고 있습니다. 잠시 후 모의 주문해 주세요.", true);
    return;
  }
  if (!hasMemberSession()) {
    showOrderMessage("로그인 후 모의 주문해 주세요.", true);
    return;
  }
  const quantity = quantityInput.valueAsNumber;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 2147483647) {
    showOrderMessage("수량은 1 이상 2,147,483,647 이하의 정수로 입력해 주세요.", true);
    quantityInput.focus();
    return;
  }
  if (!isOrderableBook(book)) {
    showOrderMessage("도서 정보를 확인할 수 없습니다. 목록을 새로고침해 주세요.", true);
    return;
  }
  const userId = currentUser.id;
  pendingOrderBooks.add(book.id);
  updateOrderControls();
  showOrderMessage(`“${book.title}” 모의 주문을 저장하고 있습니다.`);
  try {
    // 서비스가 Supabase Auth에 회원을 다시 확인한 뒤 회원 ID를 결정합니다.
    await getAPI().placeOrder(book, quantity, userId);
    if (hasMemberSession() && currentUser.id === userId) {
      showOrderMessage(`모의 주문이 완료되었습니다. (${book.title}, ${quantity}권) 실제 결제와 배송은 없습니다.`);
      void loadMyOrders();
    }
  } catch (error) {
    logSafeError("mock-order", error);
    if (hasMemberSession() && currentUser.id === userId) showOrderMessage(orderErrorMessage(error), true);
  } finally {
    pendingOrderBooks.delete(book.id);
    updateOrderControls();
  }
}

function clearMyOrders() {
  myOrdersVersion += 1;
  myOrdersController?.abort();
  myOrdersController = null;
  myOrdersList.replaceChildren();
  myOrdersList.setAttribute("aria-busy", "false");
  myOrdersStatus.textContent = "";
  myOrdersError.textContent = "";
  myOrdersError.hidden = true;
  myOrdersEmpty.hidden = true;
  myOrdersRefresh.disabled = false;
}

function syncMyOrdersWithAuth() {
  const userId = !authChecking && hasMemberSession() ? currentUser.id : null;
  document.querySelector("#my-orders-content").hidden = !userId;
  document.querySelector("#my-orders-login-hint").hidden = Boolean(userId);
  if (userId === myOrdersOwnerId) return;
  myOrdersOwnerId = userId;
  clearMyOrders();
  showOrderMessage("");
  if (userId) void loadMyOrders();
}

function formatOrderPrice(price) {
  return typeof price === "number" && Number.isFinite(price) && price >= 0
    ? `${wonFormatter.format(price)}원` : "가격 정보 없음";
}

function renderMyOrders(orders) {
  const cards = document.createDocumentFragment();
  orders.forEach((order) => {
    const card = myOrderTemplate.content.cloneNode(true);
    const validQuantity = Number.isSafeInteger(order.quantity) && order.quantity >= 1;
    const validPrice = typeof order.unit_price === "number" && Number.isFinite(order.unit_price) && order.unit_price >= 0;
    card.querySelector(".my-order-title").textContent = typeof order.book_title === "string" && order.book_title.trim()
      ? order.book_title : "도서명 정보 없음";
    card.querySelector(".my-order-quantity").textContent = validQuantity ? `${order.quantity}권` : "수량 정보 없음";
    card.querySelector(".my-order-unit-price").textContent = formatOrderPrice(order.unit_price);
    card.querySelector(".my-order-total").textContent = validQuantity && validPrice
      ? formatOrderPrice(order.quantity * order.unit_price) : "합계 정보 없음";
    const date = typeof order.created === "string" ? new Date(order.created.replace(" ", "T")) : new Date(NaN);
    const time = card.querySelector(".my-order-created");
    if (Number.isNaN(date.getTime())) {
      time.textContent = "일시 정보 없음";
    } else {
      time.dateTime = date.toISOString();
      time.textContent = orderDateFormatter.format(date);
    }
    cards.append(card);
  });
  myOrdersList.replaceChildren(cards);
  myOrdersEmpty.hidden = orders.length > 0;
  myOrdersStatus.textContent = `총 ${orders.length}건의 모의 주문`;
}

function myOrdersErrorMessage(error) {
  return dataErrorMessage(error);
}

async function loadMyOrders() {
  if (authChecking || !hasMemberSession()) {
    syncMyOrdersWithAuth();
    return;
  }
  const userId = currentUser.id;
  clearMyOrders();
  const requestVersion = myOrdersVersion;
  const controller = new AbortController();
  myOrdersController = controller;
  myOrdersList.setAttribute("aria-busy", "true");
  myOrdersRefresh.disabled = true;
  myOrdersStatus.textContent = "내 주문 목록을 불러오는 중입니다.";
  const timeoutId = setTimeout(() => controller.abort(), 15000);
  try {
    // 사용자 ID 필터는 편의 기능입니다. 실제 접근 제한은 Supabase orders RLS 정책이 수행합니다.
    const orders = await getAPI().listMyOrders(userId, { signal: controller.signal });
    if (requestVersion !== myOrdersVersion || authChecking || !hasMemberSession() || currentUser.id !== userId) return;
    // 서버 설정 실수도 화면에서 감지합니다. 이 검사는 서버 RLS를 대신하지 않습니다.
    if (orders.some((order) => order.user !== userId)) {
      const error = new Error("orders RLS 확인 필요");
      error.code = "orders_rule_mismatch";
      throw error;
    }
    renderMyOrders(orders);
  } catch (error) {
    if (requestVersion !== myOrdersVersion || authChecking || !hasMemberSession() || currentUser.id !== userId) return;
    logSafeError("my-orders", error);
    myOrdersError.textContent = myOrdersErrorMessage(error);
    myOrdersError.hidden = false;
    myOrdersStatus.textContent = "내 주문 목록을 불러오지 못했습니다.";
  } finally {
    clearTimeout(timeoutId);
    if (requestVersion === myOrdersVersion) {
      myOrdersController = null;
      myOrdersList.setAttribute("aria-busy", "false");
      myOrdersRefresh.disabled = false;
    }
  }
}

myOrdersRefresh.addEventListener("click", loadMyOrders);

function searchBooks() {
  return loadBooks(searchInput.value.trim());
}

function cancelPendingSearch() {
  clearTimeout(searchTimer);
  searchTimer = null;
  searchVersion += 1;
  activeRequestController?.abort();
  activeRequestController = null;
}

// 입력이 0.25초 동안 멈추면 검색합니다. 붙여넣기와 검색어 삭제도 포함합니다.
searchInput.addEventListener("input", () => {
  cancelPendingSearch();
  searchTimer = setTimeout(searchBooks, 250);
});

// 폼 제출을 사용하면 검색 버튼과 Enter 키가 같은 검색을 실행합니다.
document.querySelector("#search-form").addEventListener("submit", (event) => {
  event.preventDefault();
  searchBooks();
});

function resetSearch() {
  searchInput.value = "";
  searchInput.focus();
  return loadBooks("");
}

resetSearchButton.addEventListener("click", resetSearch);
document.querySelector("#empty-reset").addEventListener("click", resetSearch);

function connectionErrorMessage(error, timedOut) {
  return timedOut ? "서버가 15초 안에 응답하지 않았습니다. 네트워크 연결을 확인해 주세요." : dataErrorMessage(error);
}

async function loadBooks(keyword = "") {
  cancelPendingSearch();
  const requestVersion = searchVersion;
  bookList.replaceChildren();
  bookList.setAttribute("aria-busy", "true");
  resetSearchButton.hidden = true;
  emptyBooks.hidden = true;
  emptySearch.hidden = true;
  booksError.hidden = true;
  searchStatus.textContent = keyword ? `“${keyword}” 검색 중입니다.` : "도서 목록을 불러오는 중입니다.";

  const controller = new AbortController();
  activeRequestController = controller;
  const timeoutId = setTimeout(() => controller.abort(), 15000);
  try {
    const books = await getAPI().listBooks(keyword, { signal: controller.signal });
    // 더 최근의 입력이 있으면 이전 응답으로 화면을 덮어쓰지 않습니다.
    if (requestVersion !== searchVersion) return;
    renderBooks(books, keyword);
  } catch (error) {
    if (requestVersion !== searchVersion) return;
    logSafeError("books", error);
    errorMessage.textContent = connectionErrorMessage(error, controller.signal.aborted);
    errorServer.textContent = `서비스: Supabase / 테이블: books`;
    booksError.hidden = false;
    searchStatus.textContent = keyword ? `“${keyword}” 검색에 실패했습니다.` : "도서 목록을 불러오지 못했습니다.";
  } finally {
    clearTimeout(timeoutId);
    if (requestVersion === searchVersion) {
      activeRequestController = null;
      bookList.setAttribute("aria-busy", "false");
      resetSearchButton.hidden = keyword === "";
    }
  }
}

document.querySelector("#retry-books").addEventListener("click", searchBooks);
document.querySelector("#reload-books").addEventListener("click", resetSearch);

// 로그인과 회원가입은 별도 동작이며, 가입만으로는 로그인하지 않습니다.
const accountTabs = [...document.querySelectorAll('[role="tab"]')];

function selectAccountTab(selectedTab) {
  accountTabs.forEach((tab) => {
    const isSelected = tab === selectedTab;
    tab.setAttribute("aria-selected", String(isSelected));
    tab.tabIndex = isSelected ? 0 : -1;
    document.getElementById(tab.getAttribute("aria-controls")).hidden = !isSelected;
  });
}

accountTabs.forEach((tab, index) => {
  tab.addEventListener("click", () => selectAccountTab(tab));
  tab.addEventListener("keydown", (event) => {
    let nextIndex;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % accountTabs.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + accountTabs.length) % accountTabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = accountTabs.length - 1;
    else return;

    event.preventDefault();
    selectAccountTab(accountTabs[nextIndex]);
    accountTabs[nextIndex].focus();
  });
});

const loginForm = document.querySelector("#login-form");
const signupForm = document.querySelector("#signup-form");
const loginEmail = document.querySelector("#login-email");
const loginPassword = document.querySelector("#login-password");
const signupEmail = document.querySelector("#signup-email");
const signupPassword = document.querySelector("#signup-password");
const signupPasswordConfirm = document.querySelector("#signup-password-confirm");
const authMessage = document.querySelector("#auth-message");
const logoutButton = document.querySelector("#logout-button");
let authBusy = false;
let authChecking = true;

function showAuthMessage(message, isError = false) {
  authMessage.textContent = message;
  authMessage.classList.toggle("is-error", isError);
  authMessage.hidden = !message;
}

function hasMemberSession() {
  return Boolean(currentUser?.id && currentUser.email && sessionExpiresAt > Date.now() / 1000);
}

function renderAuthState() {
  const loggedIn = !authChecking && hasMemberSession();
  const disabled = authBusy || authChecking || !api;
  document.querySelector("#account-forms").hidden = loggedIn;
  document.querySelector("#logged-in-panel").hidden = !loggedIn;
  document.querySelector("#session-email").textContent = loggedIn ? currentUser.email : "";
  document.querySelector("#session-status").textContent = authChecking ? "로그인 상태 확인 중" : loggedIn ? "로그인 상태" : "로그인하지 않은 상태";
  document.querySelector("#auth-status-badge").textContent = authChecking ? "확인 중" : loggedIn ? "로그인됨" : "비회원";
  document.querySelector("#account-nav").textContent = loggedIn ? "내 계정 ↗" : "로그인 · 회원가입 ↗";
  document.querySelector("#account-help").hidden = loggedIn;
  document.querySelector("#login-fields").disabled = disabled;
  document.querySelector("#signup-fields").disabled = disabled;
  loginForm.setAttribute("aria-busy", String(authBusy || authChecking));
  signupForm.setAttribute("aria-busy", String(authBusy || authChecking));
  accountTabs.forEach((tab) => { tab.disabled = disabled; });
  logoutButton.hidden = !loggedIn;
  logoutButton.disabled = authBusy || authChecking;
  syncMyOrdersWithAuth();
}


function logSafeError(action, error) {
  // Auth 오류 객체에는 요청 정보가 포함될 수 있어 객체·본문·비밀번호·토큰을 출력하지 않습니다.
  console.error("[마당서점] 요청 실패", { action, status: Number(error?.status) || 0,
    code: typeof error?.code === "string" && /^[a-zA-Z0-9_]+$/.test(error.code) ? error.code : "network" });
}

function memberErrorMessage(error) {
  if (error.code === "configuration") return error.message;
  if (["user_already_exists", "email_exists"].includes(error.code)) return "이미 사용 중인 이메일입니다. 로그인하거나 다른 이메일로 가입해 주세요.";
  if (error.code === "invalid_credentials") return "이메일 또는 비밀번호가 올바르지 않습니다.";
  if (error.code === "email_not_confirmed") return "가입한 이메일에서 인증 링크를 확인한 뒤 로그인해 주세요.";
  if (["weak_password", "validation_failed"].includes(error.code)) return "이메일 형식과 비밀번호 조건을 확인해 주세요.";
  if (error.code === "email_address_invalid") return "사용할 수 있는 이메일 주소를 입력해 주세요.";
  if (["over_email_send_rate_limit", "over_request_rate_limit"].includes(error.code) || Number(error.status) === 429) return "요청이 너무 많습니다. 잠시 기다린 뒤 다시 시도해 주세요.";
  if (Number(error.status) >= 400 && Number(error.status) < 500) return "입력 정보와 이메일 인증 여부를 확인해 주세요.";
  return "회원 요청을 처리하지 못했습니다. 네트워크 연결을 확인한 뒤 다시 시도해 주세요.";
}

function applySession(session) {
  sessionExpiresAt = Number(session?.expires_at) || 0;
  currentUser = session?.user?.id && session.user.email && sessionExpiresAt > Date.now() / 1000 ? session.user : null;
  renderAuthState();
}

signupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (authBusy || authChecking || hasMemberSession() || !signupForm.reportValidity()) return;
  if (signupPassword.value !== signupPasswordConfirm.value) {
    showAuthMessage("비밀번호와 비밀번호 확인이 일치하지 않습니다.", true);
    signupPasswordConfirm.focus();
    return;
  }
  const email = signupEmail.value.trim();
  authBusy = true;
  signupInProgress = true;
  showAuthMessage("회원가입을 처리하고 있습니다.");
  renderAuthState();
  try {
    const result = await getAPI().signUp(email, signupPassword.value, new URL("./", document.baseURI).href);
    applySession(null);
    signupForm.reset();
    loginEmail.value = email;
    selectAccountTab(document.querySelector("#login-tab"));
    showAuthMessage(result.possiblyRegistered
      ? "이미 가입한 이메일일 수 있습니다. 이메일 인증 여부를 확인하거나 로그인해 주세요."
      : result.requiresEmailConfirmation
        ? "회원가입 요청이 완료되었습니다. 이메일의 인증 링크를 확인한 뒤 로그인해 주세요."
        : "회원가입이 완료되었습니다. 이메일과 비밀번호로 로그인해 주세요.");
  } catch (error) {
    logSafeError("signup", error);
    showAuthMessage(memberErrorMessage(error), true);
  } finally {
    signupPassword.value = "";
    signupPasswordConfirm.value = "";
    signupInProgress = false;
    authBusy = false;
    renderAuthState();
  }
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (authBusy || authChecking || hasMemberSession() || !loginForm.reportValidity()) return;
  authBusy = true;
  showAuthMessage("로그인하고 있습니다.");
  renderAuthState();
  try {
    const session = await getAPI().signIn(loginEmail.value.trim(), loginPassword.value);
    applySession(session);
    if (!hasMemberSession()) throw new Error("로그인 상태 확인 실패");
    loginForm.reset();
    showAuthMessage("로그인되었습니다.");
  } catch (error) {
    logSafeError("login", error);
    showAuthMessage(memberErrorMessage(error), true);
  } finally {
    loginPassword.value = "";
    authBusy = false;
    renderAuthState();
  }
});

logoutButton.addEventListener("click", async () => {
  if (authBusy || authChecking) return;
  authBusy = true;
  authRevision += 1;
  applySession(null); // 서버 응답을 기다리기 전에 개인 주문 내용을 지웁니다.
  try {
    await getAPI().signOut();
    loginForm.reset();
    signupForm.reset();
    showAuthMessage("로그아웃되었습니다.");
  } catch (error) {
    logSafeError("logout", error);
    showAuthMessage("로그아웃을 완료하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.", true);
    try { applySession(await getAPI().getSession()); } catch { applySession(null); }
  } finally {
    authBusy = false;
    renderAuthState();
  }
});

async function initializeAuth() {
  try {
    unsubscribeAuth = getAPI().onAuthChange((event, session) => {
      if (signupInProgress && session) return;
      if (authChecking && event === "INITIAL_SESSION") return;
      const revision = ++authRevision;
      if (!session) applySession(null);
      // Auth 이벤트 콜백 안에서 Supabase API를 await하면 잠금 충돌이 생길 수 있습니다.
      setTimeout(() => {
        if (disposed || revision !== authRevision) return;
        authChecking = false;
        applySession(session);
      }, 0);
    });
    const revision = authRevision;
    const session = await getAPI().getSession();
    if (session) {
      const user = await getAPI().getUser(); // 저장된 캐시만 믿지 않고 서버에서 확인합니다.
      if (revision !== authRevision || disposed) return;
      if (!user || user.id !== session.user.id) throw new Error("저장된 인증 정보 확인 실패");
      applySession({ ...session, user });
    }
  } catch (error) {
    applySession(null);
    logSafeError("restore", error);
    showAuthMessage(error.code === "configuration" ? error.message : "저장된 로그인 정보를 확인하지 못했습니다. 다시 로그인해 주세요.", true);
    if (api && error.code !== "configuration") {
      try { await api.signOut(); } catch { /* 오류 객체에는 인증 정보가 있을 수 있어 출력하지 않습니다. */ }
    }
  } finally {
    authChecking = false;
    renderAuthState();
  }
}

const expiryTimer = setInterval(() => {
  if (!authChecking && currentUser && !hasMemberSession()) {
    applySession(null);
    showAuthMessage("로그인 시간이 만료되었습니다. 다시 로그인해 주세요.", true);
  }
}, 1000);

const ready = Promise.all([initializeAuth(), loadBooks()]);
return {
  ready, loadBooks, loadMyOrders, placeMockOrder, renderBooks,
  dispose() {
    disposed = true;
    unsubscribeAuth?.();
    clearInterval(expiryTimer);
    cancelPendingSearch();
    clearMyOrders();
  }
};

}

if (typeof document !== "undefined") {
  let service = null;
  let error = null;
  try { service = createConfiguredService(); } catch (caught) { error = caught; }
  createBookstoreApp(service, error);
}
