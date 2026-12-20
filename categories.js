// Both the Worker and the browser use this exact catalogue and allowlist.
globalThis.FinmapCatalog = (() => {
  const defaults = {
    Income: [
      "payroll|direct dep|salary|interest paid|interest earned|dividend",
      "banknote",
      "#18ae88",
    ],
    Transfers: [
      "transfer|xfer|autopay payment|payment thank|payment received|payment to .*card|credit card payment|card pmt|card pymt|cc payment|epayment|autopay thank|cardmember serv|online payment thank|payment - thank|amex epayment|chase credit crd",
      "repeat-2",
      "#6993ed",
    ],
    Housing: ["\\brent\\b|mortgage|apartment", "house", "#8258ee"],
    Groceries: [
      "market|trader joe|whole foods|kroger|costco|grocery|aldi|safeway",
      "shopping-basket",
      "#ff916b",
    ],
    Dining: [
      "coffee|restaurant|cafe|pizza|doordash|starbucks|chipotle|grill|uber eats",
      "utensils",
      "#ff68a3",
    ],
    Shopping: [
      "amazon|amzn|target|walmart|nike|store|etsy",
      "shopping-bag",
      "#ecae27",
    ],
    Transport: [
      "uber|lyft|transit|fuel|shell|parking|metro|exxon",
      "car",
      "#289fd6",
    ],
    Bills: [
      "utility|utilities|electric|insurance|comcast|internet|water|verizon|at&t|t-mobile|phone|energy",
      "receipt",
      "#25bba4",
    ],
    Subscriptions: [
      "netflix|spotify|hulu|disney|apple.com/bill|membership|youtube",
      "tv",
      "#ad70cf",
    ],
    Healthcare: [
      "pharmacy|medical|hospital|dental|walgreens|urgent care",
      "heart-pulse",
      "#e43e70",
    ],
    Travel: [
      "airlines|airways|hotel|airbnb|marriott|expedia",
      "plane",
      "#087ac7",
    ],
    Entertainment: [
      "cinema|theatre|ticketmaster|movie theater",
      "popcorn",
      "#ed682c",
    ],
    Fitness: ["gym|pilates|yoga|fitness", "dumbbell", "#088c83"],
    Education: [
      "tuition|university|coursera|udemy",
      "graduation-cap",
      "#544fdb",
    ],
    Pets: ["petco|petsmart|veterinary|chewy", "paw-print", "#aa5c3e"],
    Childcare: ["daycare|child care|childcare|preschool", "baby", "#c447b0"],
    Gifts: ["gift shop|florist", "gift", "#cc4582"],
    Donations: ["charity|donation|red cross", "hand-heart", "#13965f"],
    "Personal care": ["haircut|salon|barbershop", "scissors", "#9254cf"],
    "Home improvement": ["home depot|lowe.s|hardware", "hammer", "#b57719"],
    "Bank fees": [
      "overdraft fee|service fee|maintenance fee",
      "landmark",
      "#647394",
    ],
    Taxes: ["tax payment|irs usataxpymt", "file-text", "#315bbe"],
    "Auto maintenance": [
      "oil change|auto repair|autozone",
      "wrench",
      "#247991",
    ],
    Other: ["", "shapes", "#9295af"],
  };

  const icons = [
    "tag",
    "heart",
    "star",
    "sparkles",
    "wallet",
    "piggy-bank",
    "briefcase",
    "credit-card",
    "banknote",
    "landmark",
    "house",
    "hammer",
    "shopping-bag",
    "shopping-basket",
    "utensils",
    "coffee",
    "pizza",
    "cake",
    "car",
    "fuel",
    "bus",
    "bike",
    "plane",
    "train-front",
    "ship",
    "map-pin",
    "gift",
    "hand-heart",
    "paw-print",
    "baby",
    "graduation-cap",
    "book-open",
    "heart-pulse",
    "pill",
    "dumbbell",
    "scissors",
    "shirt",
    "flower-2",
    "gamepad-2",
    "popcorn",
    "music",
    "headphones",
    "tv",
    "camera",
    "smartphone",
    "laptop",
    "wifi",
    "lightbulb",
    "receipt",
    "file-text",
    "wrench",
    "umbrella",
    "trees",
    "sun",
  ];
  const colors = [
    "#7044ea",
    "#b040ae",
    "#e34072",
    "#de552c",
    "#b97807",
    "#0b9467",
    "#008893",
    "#167ad2",
    "#4861c5",
    "#59657c",
  ];
  function validate(list) {
    if (!Array.isArray(list) || list.length > 100)
      return "You can add up to 100 categories.";
    const names = new Set(Object.keys(defaults).map((n) => n.toLowerCase()));
    for (const entry of list) {
      if (
        !entry ||
        typeof entry !== "object" ||
        Array.isArray(entry) ||
        Object.keys(entry).length !== 4
      )
        return "Invalid category.";
      const { name, icon, color, type } = entry;
      if (
        typeof name !== "string" ||
        name.length > 32 ||
        name !== name.normalize("NFC").trim().replace(/ +/g, " ") ||
        !/^([\p{L}\p{N}])[\p{L}\p{N}\p{M} &’'().,+/-]*$/u.test(name) ||
        Object.hasOwn(Object.prototype, name)
      )
        return "Start with a letter or number and use up to 32 characters.";
      const key = name.toLowerCase();
      if (names.has(key)) return "That category already exists.";
      names.add(key);
      if (
        !icons.includes(icon) ||
        !colors.includes(color) ||
        !["Expense", "Bill", "Income"].includes(type)
      )
        return "Choose an available icon, color and type.";
    }
    return "";
  }
  return { defaults, icons, colors, validate };
})();
