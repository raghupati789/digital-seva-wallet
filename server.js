const express = require("express");
const bodyParser = require("body-parser");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
// CORS परवानगी (smartdigitalprintportal वरून कॉल येण्यासाठी)
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Content-Type, Authorization, x-admin-pin");
  if (req.method === "OPTIONS") {
    return res.sendStatus(200);
  }
  next();
});
const SERVICE_FEE = 15;
const DATA_DIR = path.join(__dirname, "data");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const UTR_FILE = path.join(DATA_DIR, "utr_requests.json");

const RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || "";
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || "";
const RAZORPAY_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || "";
const ADMIN_PIN = process.env.ADMIN_PIN || "9421";

// Razorpay Webhook साठी RAW body (JSON parser च्या आधी!)
app.post(
  "/api/razorpay/webhook",
  express.raw({ type: "application/json" }),
  (req, res) => {
    try {
      const signature = req.headers["x-razorpay-signature"];
      if (!RAZORPAY_WEBHOOK_SECRET || !signature) {
        return res.status(400).json({ message: "Webhook secret/signature missing." });
      }

      const rawBody = Buffer.isBuffer(req.body)
        ? req.body
        : Buffer.from(JSON.stringify(req.body || {}));

      const expectedSig = crypto
        .createHmac("sha256", RAZORPAY_WEBHOOK_SECRET)
        .update(rawBody)
        .digest("hex");

      if (expectedSig !== signature) {
        return res.status(401).json({ message: "Invalid webhook signature." });
      }

      const event = JSON.parse(rawBody.toString("utf8"));
      if (event.event === "payment.captured") {
        const payment = event?.payload?.payment?.entity || {};
        const paymentId = payment.id;
        const notes = payment.notes || {};
        const mobile = notes.mobile;
        const creditAmount = Number(notes.creditAmount) || Math.round((Number(payment.amount) || 0) / 100);

        const data = loadData();
        const alreadyProcessed = data.processedPayments.includes(paymentId);

        if (!alreadyProcessed && mobile && creditAmount > 0) {
          const user = data.users.find((u) => u.mobile === mobile);
          if (user) {
            user.wallet = Number(user.wallet || 0) + creditAmount;
            data.processedPayments.push(paymentId);
            saveData(data);
          }
        }
      }

      return res.status(200).json({ status: "ok" });
    } catch (err) {
      console.error("Webhook error:", err);
      return res.status(500).json({ message: "Webhook processing failed." });
    }
  }
);

app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, "public")));

function ensureDataFiles() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(USERS_FILE)) {
    const initial = {
      users: [
        {
          mobile: "9999999999",
          password: "123",
          shopName: "नितीन कृषी केंद्र (डेमो)",
          wallet: 100
        }
      ],
      processedPayments: []
    };
    fs.writeFileSync(USERS_FILE, JSON.stringify(initial, null, 2));
  }
  if (!fs.existsSync(UTR_FILE)) {
    fs.writeFileSync(UTR_FILE, JSON.stringify({ requests: [] }, null, 2));
  }
}

function loadData() {
  ensureDataFiles();
  const parsed = JSON.parse(fs.readFileSync(USERS_FILE, "utf8"));
  return {
    users: Array.isArray(parsed.users) ? parsed.users : [],
    processedPayments: Array.isArray(parsed.processedPayments) ? parsed.processedPayments : []
  };
}

function saveData(data) {
  ensureDataFiles();
  fs.writeFileSync(USERS_FILE, JSON.stringify(data, null, 2));
}

function loadUtrRequests() {
  ensureDataFiles();
  const parsed = JSON.parse(fs.readFileSync(UTR_FILE, "utf8"));
  return Array.isArray(parsed.requests) ? parsed.requests : [];
}

function saveUtrRequests(requests) {
  ensureDataFiles();
  fs.writeFileSync(UTR_FILE, JSON.stringify({ requests }, null, 2));
}

function requireAdmin(req, res, next) {
  const pin = req.headers["x-admin-pin"] || req.body?.adminPin;
  if (pin !== ADMIN_PIN) {
    return res.status(403).json({ message: "अवैध Admin PIN." });
  }
  next();
}

// नोंदणी
app.post("/api/register", (req, res) => {
  const { mobile, password, shopName } = req.body;
  if (!mobile || !password || !shopName) {
    return res.status(400).json({ message: "सर्व माहिती भरा." });
  }
  const data = loadData();
  if (data.users.find((u) => u.mobile === mobile)) {
    return res.status(400).json({ message: "हा मोबाईल नंबर आधीच नोंदणीकृत आहे." });
  }
  const newUser = { mobile, password, shopName, wallet: 0 };
  data.users.push(newUser);
  saveData(data);
  res.json({ message: "नोंदणी यशस्वी झाली!", user: newUser });
});

// लॉगिन
app.post("/api/login", (req, res) => {
  const { mobile, password } = req.body;
  const data = loadData();
  const user = data.users.find((u) => u.mobile === mobile && u.password === password);
  if (!user) {
    return res.status(401).json({ message: "चुकीचा मोबाईल नंबर किंवा पासवर्ड." });
  }
  res.json({ message: "लॉगिन यशस्वी!", user });
});

// सेवा शुल्क कपात
app.post("/api/deduct", (req, res) => {
  const { mobile, serviceName } = req.body;
  const data = loadData();
  const user = data.users.find((u) => u.mobile === mobile);
  if (!user) {
    return res.status(404).json({ message: "युझर सापडला नाही." });
  }
  if (user.wallet < SERVICE_FEE) {
    return res.status(400).json({
      message: `वॉलेटमध्ये पुरेसा बॅलन्स नाही (किमान ₹${SERVICE_FEE} आवश्यक). कृपया वॉलेट रिचार्ज करा.`
    });
  }
  user.wallet -= SERVICE_FEE;
  saveData(data);
  res.json({
    message: `${serviceName || "सेवा"} पूर्ण झाली! वॉलेटमधून ₹${SERVICE_FEE} वजा केले.`,
    wallet: user.wallet
  });
});

// जुन्या फ्रंटएंडसाठी डेमो बॅलन्स (फाइलमध्ये सेव्ह होते)
app.post("/api/add-demo-balance", (req, res) => {
  const { mobile, amount } = req.body;
  const data = loadData();
  const user = data.users.find((u) => u.mobile === mobile);
  if (!user) {
    return res.status(404).json({ message: "युझर सापडला नाही." });
  }
  const addAmt = Number(amount) || 100;
  user.wallet = Number(user.wallet || 0) + addAmt;
  saveData(data);
  res.json({
    message: `डेमो बॅलन्समध्ये ₹${addAmt} जोडले.`,
    wallet: user.wallet
  });
});

// UPI QR + Manual UTR सबमिट
app.post("/api/upi/submit-utr", (req, res) => {
  const { mobile, amount, creditAmount, utr } = req.body;
  const cleanUtr = String(utr || "").trim();
  const paidAmt = Number(amount) || 0;
  const creditAmt = Number(creditAmount) || paidAmt;

  if (!mobile || !cleanUtr || paidAmt <= 0) {
    return res.status(400).json({ message: "मोबाईल, रक्कम आणि UTR नंबर भरा." });
  }

  const data = loadData();
  const user = data.users.find((u) => u.mobile === mobile);
  if (!user) {
    return res.status(404).json({ message: "युझर सापडला नाही." });
  }

  const requests = loadUtrRequests();
  const duplicate = requests.find(
    (r) => r.utr === cleanUtr && (r.status === "pending" || r.status === "approved")
  );
  if (duplicate) {
    return res.status(400).json({ message: "हा UTR नंबर आधीच नोंदवला/मंजूर केला आहे." });
  }

  const reqObj = {
    id: `UTR-${Date.now()}`,
    mobile,
    shopName: user.shopName,
    amount: paidAmt,
    creditAmount: creditAmt,
    utr: cleanUtr,
    status: "pending",
    createdAt: new Date().toISOString()
  };

  requests.unshift(reqObj);
  saveUtrRequests(requests);

  res.json({
    message: "UTR विनंती सबमिट झाली. Admin मंजुरीनंतर वॉलेटमध्ये रक्कम जमा होईल.",
    request: reqObj
  });
});

// Admin: प्रलंबित/सर्व UTR विनंत्या
app.get("/api/admin/utr-requests", requireAdmin, (req, res) => {
  const requests = loadUtrRequests();
  res.json({ requests });
});

// Admin: UTR मंजूर करून वॉलेटमध्ये क्रेडिट
app.post("/api/admin/approve-utr", requireAdmin, (req, res) => {
  const { id } = req.body;
  const requests = loadUtrRequests();
  const item = requests.find((r) => r.id === id);

  if (!item) {
    return res.status(404).json({ message: "विनंती सापडली नाही." });
  }
  if (item.status === "approved") {
    return res.status(400).json({ message: "ही विनंती आधीच मंजूर झाली आहे." });
  }

  const data = loadData();
  const user = data.users.find((u) => u.mobile === item.mobile);
  if (!user) {
    return res.status(404).json({ message: "युझर सापडला नाही." });
  }

  user.wallet = Number(user.wallet || 0) + Number(item.creditAmount || item.amount);
  item.status = "approved";
  item.approvedAt = new Date().toISOString();

  saveData(data);
  saveUtrRequests(requests);

  res.json({
    message: `UTR ${item.utr} मंजूर! ${user.shopName} च्या वॉलेटमध्ये ₹${item.creditAmount} जमा.`,
    wallet: user.wallet
  });
});

// Admin: UTR नाकारणे
app.post("/api/admin/reject-utr", requireAdmin, (req, res) => {
  const { id } = req.body;
  const requests = loadUtrRequests();
  const item = requests.find((r) => r.id === id);
  if (!item) {
    return res.status(404).json({ message: "विनंती सापडली नाही." });
  }
  item.status = "rejected";
  item.rejectedAt = new Date().toISOString();
  saveUtrRequests(requests);
  res.json({ message: `UTR ${item.utr} नाकारला.` });
});

// Razorpay Order तयार करणे (खाते सक्रिय झाल्यावर वापरण्यासाठी)
app.post("/api/razorpay/create-order", async (req, res) => {
  try {
    if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) {
      return res.status(503).json({ message: "Razorpay keys कॉन्फिगर नाहीत." });
    }
    const { mobile, amount, creditAmount } = req.body;
    const rupees = Number(amount) || 105;
    const auth = Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString("base64");

    const response = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        amount: Math.round(rupees * 100),
        currency: "INR",
        receipt: `rcpt_${Date.now()}`,
        notes: {
          mobile: String(mobile || ""),
          creditAmount: String(creditAmount || rupees)
        }
      })
    });

    const order = await response.json();
    if (!response.ok) {
      return res.status(response.status).json({ message: "Razorpay order तयार झाला नाही.", order });
    }
    res.json({ keyId: RAZORPAY_KEY_ID, order });
  } catch (err) {
    console.error("Create order error:", err);
    res.status(500).json({ message: "Order तयार करताना एरर आला." });
  }
});

app.get("/api/user/:mobile", (req, res) => {
  const data = loadData();
  const user = data.users.find((u) => u.mobile === req.params.mobile);
  if (!user) return res.status(404).json({ message: "युझर सापडला नाही." });
  res.json({ user });
});

app.listen(PORT, () => {
  ensureDataFiles();
  console.log(`Server running on port ${PORT}`);
});
