'use strict';

//письмо принято SMTP-сервером. email.send возвращает результат nodemailer только при успешном ответе сервера (2xx),
//при ошибке - false. Текст ответа у серверов разный ("250 OK id=..." у Beget, "250 2.0.0 Ok: queued" у Mailpit/Postfix),
//поэтому проверяем не его, а что сервер принял хотя бы одного получателя
module.exports=(emailResult)=>((typeof emailResult==='object') && (emailResult!==null)
  && (Array.isArray(emailResult.accepted)) && (emailResult.accepted.length>0));
