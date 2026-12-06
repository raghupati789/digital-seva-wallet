const express = require("express");
const bodyParser = require("body-parser");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, "public")));

// तात्पुरता युझर डेटा (पुढे डेटाबेस/फाइलमध्ये सेव्ह करूया)
const users = [
  {
    mobile: "9999999999",
    password: "123",
    shopName: "डेमो सेवा केंद्र",
    wallet: 0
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

app.get("/api/user/:mobile", (req, res) => {
  const user = users.find((u) => u.mobile === req.params.mobile);
  if (!user) return res.status(404).json({ message: "युझर सापडला नाही." });
  res.json({ user });
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
