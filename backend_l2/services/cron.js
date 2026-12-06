'use strict';
const query = require('../db_apis/query.js');


module.exports=async ()=> {
  const now = new Date();
  const target = new Date();
  target.setHours(23, 30, 0, 0);

  if (now > target) {
    // If current time is past the target time, set it for the next day
    target.setDate(target.getDate() + 1);
  }

  const timeUntilTarget = target - now;

  const executeFunction=async ()=> {
    console.log(`Begin refresh CLUSTER sensors_values USING i_sensors_values_smd`);    
    try {    
      //обновление кластера       
      //CLUSTER sensors_values USING i_sensors_values_smd;
      await query.find0({sql:`CLUSTER sensors_values USING i_sensors_values_smd`});
      console.log('Success refresh CLUSTER sensors_values USING i_sensors_values_smd');    
    } catch (err) {
      console.log(err);
    }
  }

  setTimeout(() => {
    executeFunction();
    setInterval(executeFunction, 24 * 60 * 60 * 1000); // Every 24 hours
  }, timeUntilTarget);  
}
