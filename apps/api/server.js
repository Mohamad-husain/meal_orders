
const express = require("express");

const app = express();

app.use(express.json());

app.get("/", (req, res) => {
  res.send("Hello from Node.js!");
});

app.get("/api/users", (req, res) => {
  res.json([
    { id: 1, name: "Mohammad" },
    { id: 2, name: "Ahmad" }
  ]);
});

const PORT = 5000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
