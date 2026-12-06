const express = require("express");
const bodyParser = require("body-parser");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, "public")));

const SERVICE_FEE = 15;

// तात्पुरता युझर डेटा (पुढे डेटाबेस/फाइलमध्ये सेव्ह करूया)
const users = [
  {
    mobile: "9999999999",
    password: "123",
    shopName: "डेमो सेवा केंद्र",
    wallet: 100
  }
];

app.post("/api/register", (req, res) => {
  const { mobile, password, shopName } = req.body;
  if (!mobile || !password || !shopName) {
    return res.status(400).json({ message: "सर्व माहिती भरा." });
  }
  const exists = users.find((u) => u.mobile === mobile);
  if (exists) {
    return res.status(400).json({ message: "हा मोबाईल नंबर आधीच नोंदणीकृत आहे." });
  }
  const newUser = { mobile, password, shopName, wallet: 0 };
  users.push(newUser);
  res.json({ message: "नोंदणी यशस्वी झाली!", user: newUser });
});

app.post("/api/login", (req, res) => {
  const { mobile, password } = req.body;
  const user = users.find((u) => u.mobile === mobile && u.password === password);
  if (!user) {
    return res.status(401).json({ message: "चुकीचा मोबाईल नंबर किंवा पासवर्ड." });
  }
  res.json({ message: "लॉगिन यशस्वी!", user });
});

app.post("/api/deduct", (req, res) => {
  const { mobile, serviceName } = req.body;
  const user = users.find((u) => u.mobile === mobile);
  if (!user) {
    return res.status(404).json({ message: "युझर सापडला नाही." });
  }
  if (user.wallet < SERVICE_FEE) {
    return res.status(400).json({
      message: `वॉलेटमध्ये पुरेसा बॅलन्स नाही (किमान ₹${SERVICE_FEE} आवश्यक). कृपया वॉलेट रिचार्ज करा.`
    });
  }
  user.wallet -= SERVICE_FEE;
  res.json({
    message: `${serviceName || "सेवा"} पूर्ण झाली! वॉलेटमधून ₹${SERVICE_FEE} वजा केले.`,
    wallet: user.wallet
  });
});

// टप्पा २ चाचणीसाठी तात्पुरते ₹100 जोडण्याचा मार्ग (टप्पा ३ मध्ये Razorpay ने बदलेल)
app.post("/api/add-demo-balance", (req, res) => {
  const { mobile, amount } = req.body;
  const user = users.find((u) => u.mobile === mobile);
  if (!user) {
    return res.status(404).json({ message: "युझर सापडला नाही." });
  }
  const addAmt = Number(amount) || 100;
  user.wallet += addAmt;
  res.json({
    message: `डेमो बॅलन्समध्ये ₹${addAmt} जोडले.`,
    wallet: user.wallet
  });
});

app.get("/api/user/:mobile", (req, res) => {
  const user = users.find((u) => u.mobile === req.params.mobile);
  if (!user) return res.status(404).json({ message: "युझर सापडला नाही." });
  res.json({ user });
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
