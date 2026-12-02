const SHOP_PRODUCTS = [
  {
    slug: "blue-mug",
    name: "Blue mug",
    price: "£8.00",
    description: "A sturdy blue mug for tea or coffee.",
  },
  {
    slug: "red-teapot",
    name: "Red teapot",
    price: "£24.50",
    description: "A red teapot that pours without dripping.",
  },
  {
    slug: "green-bowl",
    name: "Green bowl",
    price: "£12.00",
    description: "A deep green bowl for soup or cereal.",
  },
];

const SHOP_ORDERS = [
  { number: "1042", placedDaysAgo: 2, item: "Blue mug", total: "£8.00", status: "Processing" },
  { number: "1038", placedDaysAgo: 9, item: "Red teapot", total: "£24.50", status: "Delivered" },
  { number: "1031", placedDaysAgo: 30, item: "Green bowl", total: "£12.00", status: "Delivered" },
];

const SHOP_TEST_USER = {
  email: "ada@example.test",
  password: "correct-horse-battery",
  firstName: "Ada",
};
const BASKET_ROWS_DELAY_MS = 600;
const ORDER_ROWS_DELAY_MS = 1500;

function readBasketSlugs() {
  return JSON.parse(localStorage.getItem("shop.basket") ?? "[]");
}

function isSignedIn() {
  return localStorage.getItem("shop.signedIn") === "yes";
}

function showBasketStatus() {
  const count = readBasketSlugs().length;
  document.getElementById("basket-status").textContent =
    `Basket: ${count} ${count === 1 ? "item" : "items"}`;
}

function showSignedInNavigation() {
  for (const link of document.querySelectorAll("[data-signed-in-only]"))
    link.hidden = !isSignedIn();
  for (const link of document.querySelectorAll("[data-signed-out-only]"))
    link.hidden = isSignedIn();
}

function formatPlacedDate(daysAgo) {
  const placed = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
  return placed.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

async function readShopSwitches() {
  const response = await fetch("/switches.json");
  return response.ok ? response.json() : {};
}

async function showGiftWrapOptionIfSwitchedOn() {
  const switches = await readShopSwitches();
  if (!switches["gift-wrap"]) return;
  const message = document.getElementById("gift-wrap-message");
  const checkbox = document.getElementById("gift-wrap-checkbox");
  checkbox.addEventListener("change", () => {
    message.textContent = checkbox.checked ? "Gift wrap added" : "Gift wrap removed";
  });
  document.getElementById("gift-wrap-option").hidden = false;
}

function showPlaceOrderSection() {
  const termsCheckbox = document.getElementById("terms-checkbox");
  const placeOrderButton = document.getElementById("place-order-button");
  termsCheckbox.addEventListener("change", () => {
    placeOrderButton.disabled = !termsCheckbox.checked;
  });
  placeOrderButton.addEventListener("click", () => {
    document.getElementById("place-order-message").textContent = "Order placed";
  });
  document.getElementById("place-order-section").hidden = false;
}

function countCsvDataRows(csvText) {
  const lines = csvText.split(/\r?\n/).filter((line) => line.trim() !== "");
  return Math.max(lines.length - 1, 0);
}

async function showImportedFile(file, message, singular, plural) {
  const rowCount = countCsvDataRows(await file.text());
  message.textContent = `${rowCount} ${rowCount === 1 ? singular : plural} read from ${file.name}`;
}

function addCell(row, text) {
  const cell = document.createElement("td");
  cell.textContent = text;
  row.append(cell);
  return cell;
}

const shopPageSetup = {
  home() {},

  "sign-in"() {
    const form = document.getElementById("sign-in-form");
    const error = document.getElementById("sign-in-error");
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const email = form.elements.email.value.trim();
      const password = form.elements.password.value;
      if (email === SHOP_TEST_USER.email && password === SHOP_TEST_USER.password) {
        localStorage.setItem("shop.signedIn", "yes");
        location.assign("/account");
        return;
      }
      error.textContent = "That email and password do not match an account.";
      error.hidden = false;
    });
  },

  account() {
    if (!isSignedIn()) {
      location.replace("/sign-in");
      return;
    }
    document.getElementById("account-heading").textContent =
      `Welcome back, ${SHOP_TEST_USER.firstName}`;
    document.getElementById("sign-out-button").addEventListener("click", () => {
      localStorage.removeItem("shop.signedIn");
      location.assign("/");
    });
  },

  products() {
    const list = document.getElementById("product-list");
    for (const product of SHOP_PRODUCTS) {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = `/products/${product.slug}`;
      link.textContent = product.name;
      item.append(link, ` ${product.price}`);
      list.append(item);
    }
  },

  product() {
    const slug = location.pathname.split("/").pop();
    const product = SHOP_PRODUCTS.find((candidate) => candidate.slug === slug);
    if (!product) {
      document.getElementById("product-heading").textContent = "Product not found";
      document.getElementById("add-to-basket-button").hidden = true;
      return;
    }
    document.title = `${product.name} · Corner Shop`;
    document.getElementById("product-heading").textContent = product.name;
    document.getElementById("product-description").textContent = product.description;
    document.getElementById("product-price").textContent = product.price;
    document.getElementById("add-to-basket-button").addEventListener("click", () => {
      localStorage.setItem("shop.basket", JSON.stringify([...readBasketSlugs(), product.slug]));
      showBasketStatus();
    });
  },

  basket() {
    setTimeout(() => {
      document.getElementById("basket-loading").hidden = true;
      const slugs = readBasketSlugs();
      if (slugs.length === 0) {
        document.getElementById("basket-empty").hidden = false;
        return;
      }
      const table = document.getElementById("basket-table");
      const body = table.querySelector("tbody");
      const quantityBySlug = new Map();
      for (const slug of slugs) quantityBySlug.set(slug, (quantityBySlug.get(slug) ?? 0) + 1);
      for (const [slug, quantity] of quantityBySlug) {
        const product = SHOP_PRODUCTS.find((candidate) => candidate.slug === slug);
        const row = document.createElement("tr");
        addCell(row, product.name);
        addCell(row, String(quantity));
        addCell(row, product.price);
        body.append(row);
      }
      table.hidden = false;
      const total = document.getElementById("basket-total");
      total.textContent = `${slugs.length} ${slugs.length === 1 ? "item" : "items"} in your basket`;
      total.hidden = false;
      showPlaceOrderSection();
      void showGiftWrapOptionIfSwitchedOn();
    }, BASKET_ROWS_DELAY_MS);
  },

  "import-orders"() {
    const ordersInput = document.getElementById("orders-file-input");
    const ordersMessage = document.getElementById("orders-import-message");
    ordersInput.addEventListener("change", () => {
      const file = ordersInput.files[0];
      if (file) void showImportedFile(file, ordersMessage, "order was", "orders were");
    });

    const returnsInput = document.getElementById("returns-file-input");
    const returnsDropArea = document.getElementById("returns-drop-area");
    const returnsMessage = document.getElementById("returns-import-message");
    const showReturnsFile = (file) => {
      if (file) void showImportedFile(file, returnsMessage, "return was", "returns were");
    };
    returnsDropArea.addEventListener("click", () => returnsInput.click());
    returnsDropArea.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") returnsInput.click();
    });
    returnsDropArea.addEventListener("dragover", (event) => event.preventDefault());
    returnsDropArea.addEventListener("drop", (event) => {
      event.preventDefault();
      showReturnsFile(event.dataTransfer.files[0]);
    });
    returnsInput.addEventListener("change", () => showReturnsFile(returnsInput.files[0]));
  },

  orders() {
    if (!isSignedIn()) {
      location.replace("/sign-in");
      return;
    }
    const body = document.querySelector("#orders-table tbody");
    const message = document.getElementById("order-message");
    let openMenu = null;

    function closeOpenMenu() {
      if (!openMenu) return;
      openMenu.menu.remove();
      openMenu.button.setAttribute("aria-expanded", "false");
      openMenu = null;
    }

    function addMenuItem(menu, label, onChoose) {
      const item = document.createElement("button");
      item.type = "button";
      item.setAttribute("role", "menuitem");
      item.textContent = label;
      item.addEventListener("click", () => {
        closeOpenMenu();
        onChoose();
      });
      menu.append(item);
    }

    setTimeout(() => {
      document.getElementById("orders-loading").remove();
      document.getElementById("orders-table").removeAttribute("aria-busy");
      for (const order of SHOP_ORDERS) {
        const row = document.createElement("tr");
        addCell(row, order.number);
        addCell(row, formatPlacedDate(order.placedDaysAgo));
        addCell(row, order.item);
        addCell(row, order.total);
        const statusCell = addCell(row, order.status);
        const actionsCell = addCell(row, "");
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "Actions";
        button.setAttribute("aria-haspopup", "menu");
        button.setAttribute("aria-expanded", "false");
        button.addEventListener("click", (event) => {
          event.stopPropagation();
          const wasOpenHere = openMenu?.button === button;
          closeOpenMenu();
          if (wasOpenHere) return;
          const menu = document.createElement("div");
          menu.setAttribute("role", "menu");
          menu.setAttribute("aria-label", `Actions for order ${order.number}`);
          addMenuItem(menu, "View details", () => {
            message.textContent = `Order ${order.number}: ${order.item}, ${order.total}`;
          });
          addMenuItem(menu, "Cancel order", () => {
            statusCell.textContent = "Cancelled";
            message.textContent = `Order ${order.number} was cancelled.`;
          });
          actionsCell.append(menu);
          button.setAttribute("aria-expanded", "true");
          openMenu = { menu, button };
        });
        actionsCell.append(button);
        body.append(row);
      }
    }, ORDER_ROWS_DELAY_MS);

    document.addEventListener("click", closeOpenMenu);
  },
};

showBasketStatus();
showSignedInNavigation();
shopPageSetup[document.body.dataset.page]?.();
