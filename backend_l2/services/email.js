const nodemailer = require('nodemailer'),
      configs = require('../configs/configs.js');

let transporter;     

const init=async ()=>{
  //console.log(emailConfig);
  if (!!configs.email) {
    const emailConfig=configs.email;
    console.log('Initializing email module');
    try {
      if (emailConfig.host==="smtp.ethereal.email") {
        // Generate test SMTP service account from ethereal.email
        // Only needed if you don't have a real mail account for testing
        const testAccount = await nodemailer.createTestAccount();
        emailConfig.auth.user=testAccount.user;
        emailConfig.auth.pass=testAccount.pass;
      }
      else {
        if (!!!emailConfig.auth.user) {
          delete emailConfig.auth;
        }
      }
      transporter = nodemailer.createTransport(emailConfig);
      console.log('Email module run');
    } catch (err) {
      console.log('Error initializing email module',err);
      return false;
    }
  }
  return true;
}

const send=async (emailOptionsIn)=>{
  try {
    return await transporter.sendMail(emailOptionsIn);
  } catch (err) {
    console.log('Error send email',err);
    return false;
  }    
}

module.exports={
  init,
  send
};
