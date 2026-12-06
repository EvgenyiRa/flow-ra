'use strict';
const configs=require('../configs/configs.js'),
      {defLang,normLang}=require('./i18n.js');

//письма на языке пользователя (единственные тексты, которые переводит сервер: письмо фронтенд не показывает,
//а принимать текст письма от клиента нельзя). lang - из запроса (вход, регистрация) или сессии (user.lang);
//нет/неизвестный - русский. Вставляемые значения экранируются
const esc=(v)=>String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

const linkStyle='color: #104B82; text-decoration: none; font-weight: bold;';

//общие части письма
const common={
  ru:{
    hello:'Здравствуйте!',
    dear:'Уважаемый Пользователь!',
    support:(contacts)=>`Если Вы этого не делали, пожалуйста обратитесь в техническую поддержку ресурса, написав об этой проблеме в мессенджерах WhatsApp или Telegram по номеру телефона, указанному на странице ${contacts}`,
    contacts:'контакты',
    auto:'Данное сообщение отправлено автоматически. Пожалуйста, не отвечайте на него.'
  },
  en:{
    hello:'Hello!',
    dear:'Dear User,',
    support:(contacts)=>`If you did not do this, please contact the site support team via WhatsApp or Telegram at the phone number listed on the ${contacts} page`,
    contacts:'contacts',
    auto:'This message was sent automatically. Please do not reply to it.'
  },
  zh:{
    hello:'您好！',
    dear:'尊敬的用户：',
    support:(contacts)=>`如果这不是您本人的操作，请通过 WhatsApp 或 Telegram 联系网站技术支持，电话号码见${contacts}页面`,
    contacts:'联系方式',
    auto:'此邮件为系统自动发送，请勿回复。'
  }
};

//письма: subject, title, intro(host) - первый абзац, codeLabel - подпись к коду, after - текст после кода,
//extra - дополнительные абзацы, support(contacts) - вместо общего текста о поддержке
const tpl={
  //код входа (двухфакторная аутентификация): {code,minutes}
  authCode:{
    ru:{
      subject:(p)=>`Код для входа на сайт ${p.host}`,
      intro:(p)=>`На сайте ${p.hostLink} выполняется вход в Вашу учетную запись.`,
      codeLabel:'Для подтверждения входа введите код:',
      after:(p)=>`Код действует ${p.minutes} мин. Никому не сообщайте его.`,
      support:(contacts)=>`Если Вы не выполняли вход, значит Ваш пароль известен посторонним: срочно смените его в разделе настроек и обратитесь в техническую поддержку ресурса, написав об этой проблеме в мессенджерах WhatsApp или Telegram по номеру телефона, указанному на странице ${contacts}`
    },
    en:{
      subject:(p)=>`Sign-in code for ${p.host}`,
      intro:(p)=>`Someone is signing in to your account on ${p.hostLink}.`,
      codeLabel:'To confirm the sign-in, enter the code:',
      after:(p)=>`The code is valid for ${p.minutes} min. Do not share it with anyone.`,
      support:(contacts)=>`If you did not try to sign in, your password is known to someone else: change it immediately in the settings and contact the site support team via WhatsApp or Telegram at the phone number listed on the ${contacts} page`
    },
    zh:{
      subject:(p)=>`${p.host} 登录验证码`,
      intro:(p)=>`有人正在 ${p.hostLink} 登录您的账户。`,
      codeLabel:'请输入以下验证码以确认登录：',
      after:(p)=>`验证码 ${p.minutes} 分钟内有效，请勿告诉任何人。`,
      support:(contacts)=>`如果这不是您本人的登录操作，说明您的密码已被他人知晓：请立即在设置中修改密码，并通过 WhatsApp 或 Telegram 联系网站技术支持，电话号码见${contacts}页面`
    }
  },
  //код подтверждения регистрации: {code}
  regCode:{
    ru:{
      subject:(p)=>`Регистрация на сайте ${p.host}`,
      intro:(p)=>`На сайте ${p.hostLink} произведена регистрация пользователя с указанием этого Email.`,
      codeLabel:'Для подтверждения регистрации воспользуйтесь кодом:'
    },
    en:{
      subject:(p)=>`Registration on ${p.host}`,
      intro:(p)=>`A user account has been registered on ${p.hostLink} with this email address.`,
      codeLabel:'To confirm the registration, use the code:'
    },
    zh:{
      subject:(p)=>`${p.host} 注册`,
      intro:(p)=>`有人使用此邮箱在 ${p.hostLink} 注册了账户。`,
      codeLabel:'请使用以下验证码确认注册：'
    }
  },
  //код подтверждения нового email (настройки): {code}
  emailChangeCode:{
    ru:{
      subject:()=>'Подтверждение смены E-mail',
      title:(p)=>`Изменение E-mail на сайте ${p.host}`,
      intro:(p)=>`На сайте ${p.hostLink} произведено изменение E-mail на этот адрес.`,
      codeLabel:'Для подтверждения изменения воспользуйтесь кодом:'
    },
    en:{
      subject:()=>'Email change confirmation',
      title:(p)=>`Email change on ${p.host}`,
      intro:(p)=>`The email address of an account on ${p.hostLink} has been changed to this address.`,
      codeLabel:'To confirm the change, use the code:'
    },
    zh:{
      subject:()=>'确认更改邮箱',
      title:(p)=>`${p.host} 更改邮箱`,
      intro:(p)=>`${p.hostLink} 上某个账户的邮箱已更改为此地址。`,
      codeLabel:'请使用以下验证码确认更改：'
    }
  },
  //оповещение на старый email о смене адреса: {email} - новый адрес
  emailChangeNotice:{
    ru:{
      subject:()=>'Оповещение смены E-mail',
      title:(p)=>`Оповещение об изменении E-mail на сайте ${p.host}`,
      intro:(p)=>`На сайте ${p.hostLink} происходит попытка изменения E-mail с текущего на адрес ${p.email}.`
    },
    en:{
      subject:()=>'Email change notice',
      title:(p)=>`Email change notice for ${p.host}`,
      intro:(p)=>`There is an attempt on ${p.hostLink} to change your email from the current one to ${p.email}.`
    },
    zh:{
      subject:()=>'邮箱更改通知',
      title:(p)=>`${p.host} 邮箱更改通知`,
      intro:(p)=>`有人正在 ${p.hostLink} 尝试将您的邮箱从当前地址更改为 ${p.email}。`
    }
  },
  //восстановление пароля: {pwd} - новый пароль
  pwdRestore:{
    ru:{
      subject:(p)=>`Восстановление пароля ${p.host}`,
      title:(p)=>`Восстановление пароля на сайте ${p.host}`,
      intro:(p)=>`На сайте ${p.hostLink} произведено восстановление пароля.`,
      extra:(p)=>[`Ваш новый пароль: <b>${p.pwd}</b>`,'Пароль можно поменять в разделе настроек.']
    },
    en:{
      subject:(p)=>`Password recovery ${p.host}`,
      title:(p)=>`Password recovery on ${p.host}`,
      intro:(p)=>`Your password on ${p.hostLink} has been reset.`,
      extra:(p)=>[`Your new password: <b>${p.pwd}</b>`,'You can change the password in the settings.']
    },
    zh:{
      subject:(p)=>`${p.host} 找回密码`,
      title:(p)=>`${p.host} 找回密码`,
      intro:(p)=>`您在 ${p.hostLink} 的密码已重置。`,
      extra:(p)=>[`您的新密码：<b>${p.pwd}</b>`,'您可以在设置中修改密码。']
    }
  },
  //пароль изменён (настройки)
  pwdChanged:{
    ru:{
      subject:(p)=>`Изменение пароля ${p.host}`,
      title:(p)=>`Изменение пароля на сайте ${p.host}`,
      intro:(p)=>`На сайте ${p.hostLink} произведена смена пароля.`
    },
    en:{
      subject:(p)=>`Password change ${p.host}`,
      title:(p)=>`Password change on ${p.host}`,
      intro:(p)=>`Your password on ${p.hostLink} has been changed.`
    },
    zh:{
      subject:(p)=>`${p.host} 修改密码`,
      title:(p)=>`${p.host} 修改密码`,
      intro:(p)=>`您在 ${p.hostLink} 的密码已修改。`
    }
  }
};

//блок с кодом подтверждения
const codeBox=(code)=>`<p class="auth-code"
                      style="display: inline-block;
                            margin: 0;
                            padding: 12px 25px;
                            font-size: 1.4em;
                            font-weight: bold;
                            letter-spacing: 4px;
                            color: #104B82;
                            background: white;
                            border-radius: 8px;
                            border: 2px solid transparent;
                            background-image: linear-gradient(white, white),
                                              linear-gradient(135deg, #73A2C6, #104B82);
                            background-origin: border-box;
                            background-clip: padding-box, border-box;
                            box-shadow: 0 3px 10px rgba(16, 75, 130, 0.1);"
                    >${code}</p>`;

//письмо {subject,html}: type - ключ tpl, params - {code,minutes,email,pwd} (экранируются здесь)
const build=(type,langIn,params={})=>{
  const lang=normLang(langIn) || defLang,
        t=tpl[type][lang],
        c=common[lang],
        host=esc(configs.hostName),
        p={host,hostLink:`<a href="https://${host}" style="${linkStyle}">${host}</a>`};
  for (const key in params) {
    p[key]=esc(params[key]);
  }
  const subject=t.subject({...p,host:configs.hostName}),
        title=(t.title)?t.title(p):esc(subject),
        contacts=`<a href="https://${host}/kontakty" style="${linkStyle}">${c.contacts}</a>`,
        support=(t.support)?t.support(contacts):c.support(contacts);
  let body=`<p>${t.intro(p)}</p>`;
  if (t.codeLabel) {
    body+=`
                  <div class="code-container">
                    <p style="margin-bottom: 10px;">${t.codeLabel}</p>
                    ${codeBox(p.code)}
                    ${(t.after)?`<p style="margin-top: 10px;">${t.after(p)}</p>`:''}
                  </div>`;
  }
  if (t.extra) {
    body+=t.extra(p).map(el=>`
                  <p>${el}</p>`).join('');
  }
  const html=`<html lang="${lang}">
              <head>
                <meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>
                <title>${title}</title>
              </head>
              <body style="font-family: Verdana, sans-serif; font-weight: normal; color: #104B82; line-height: 1.6em; max-width: 600px; margin: 0 auto;">
                <div style="padding: 20px;">
                  <h3 style="margin-bottom: 5px;">${c.hello}</h3>
                  <h4 style="margin: 0 0 20px 0; font-weight: normal;">${c.dear}</h4>
                  ${body}
                  <p style="margin-top: 30px;">${support}</p>
                  <p style="margin: 30px auto 0; padding-top: 1em; font-size: 0.8em; color: grey; border-top: 1px solid #eee;">
                    ${c.auto}
                  </p>
                </div>
              </body>
            </html>`;
  return {subject,html};
}

module.exports={build};
