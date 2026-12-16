const express = require("express");

const app = express();
app.get("/", (_request, response) => response.send("ok"));

module.exports = app;
