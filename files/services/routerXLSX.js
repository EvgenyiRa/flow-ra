const express = require('express');
const routerXLSX = new express.Router();
const xlsxGet = require('../controllers/xlsxGet.js');
const xlsxSet = require('../controllers/xlsxSet.js');

routerXLSX.route('/get')
  .post(xlsxGet.post);
routerXLSX.route('/set')
  .post(xlsxSet.post);

module.exports = routerXLSX;
