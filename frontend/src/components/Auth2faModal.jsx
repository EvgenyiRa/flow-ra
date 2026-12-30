import { useState, useEffect, useRef } from 'react';
import Modal from 'react-bootstrap/Modal';
import {modalExitProps} from './modalExitGuard.js';
import Button from 'react-bootstrap/Button';
import Form from 'react-bootstrap/Form';
import {tx,txs} from '../i18n.js';

const fmtTime=(sec)=>{
  const minutes=Math.floor(sec/60),
        seconds=sec%60;
  return `${minutes.toString().padStart(2,'0')}:${seconds.toString().padStart(2,'0')}`;
}

//окно ввода кода двухфакторной аутентификации (код отправлен на email пользователя).
//data - null (окно закрыто) или {email,ttl,codeLength,sentAt,error,expired,busy}:
//sentAt - время получения кода (новое значение = новый код), expired - код недействителен по ответу сервера.
//onSubmit(code), onResend() - запросить новый код, onCancel() - вернуться к форме входа
function Auth2faModal({data,onSubmit,onResend,onCancel}) {
  const [code,setCode]=useState(''),
        [now,setNow]=useState(Date.now()),
        refInput=useRef(null);
  const sentAt=data?.sentAt,
        ttl=data?.ttl || 0,
        length=data?.codeLength || 6,
        error=data?.error || '',
        busy=(data?.busy===true);

  //новый код: очищаем поле и запускаем обратный отсчёт
  useEffect(()=>{
    if (!sentAt) {
      return;
    }
    setCode('');
    setNow(Date.now());
    const timer=setInterval(()=>setNow(Date.now()),1000);
    return ()=>clearInterval(timer);
  },[sentAt]);

  //ошибка проверки кода - выделяем введённое для повторного ввода
  useEffect(()=>{
    if ((error!=='') && (refInput.current)) {
      refInput.current.focus();
      refInput.current.select();
    }
  },[error]);

  const timeLeft=(!!sentAt)?Math.min(ttl,Math.max(0,Math.ceil((sentAt+ttl*1000-now)/1000))):0,
        expired=(data?.expired===true) || ((!!sentAt) && (timeLeft===0)),
        codeOk=(code.length===length);

  const submit=()=>{
    if ((codeOk) && (!busy) && (!expired)) {
      onSubmit(code);
    }
  }

  return (
    <Modal
      {...modalExitProps}
      show={!!data}
      size="sm"
      centered
      backdrop="static"
      dialogClassName="auth2fa-dialog"
      aria-labelledby="auth2fa-title"
      onHide={()=>{
        if (!busy) {
          onCancel();
        }
      }}
      onEntered={()=>refInput.current?.focus()}
    >
      <Modal.Header closeButton>
        <Modal.Title id="auth2fa-title">{tx('auth2fa.title')}</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <p style={{marginBottom:'0.7rem'}}>
          {tx('auth2fa.sentTo',{email:<b id="auth2faEmail">{data?.email}</b>})}
        </p>
        <Form
          noValidate
          onSubmit={(e)=>{
            e.preventDefault();
            submit();
          }}
        >
          <Form.Control
            id="auth2faCode"
            ref={refInput}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder={tx('auth2fa.codePlaceholder')}
            maxLength={length}
            value={code}
            disabled={(busy) || (expired)}
            isInvalid={error!==''}
            style={{letterSpacing:'0.3em',fontSize:'1.2rem',textAlign:'center'}}
            onChange={(e)=>setCode(e.target.value.replace(/\D/g,'').substring(0,length))}
          />
          <Form.Control.Feedback id="auth2faError" type="invalid">{txs(error)}</Form.Control.Feedback>
        </Form>
        <div id="auth2faTimer" style={{marginTop:'0.5rem',color:(expired)?'red':'#6c757d'}}>
          {(expired)?tx('auth2fa.expired'):tx('auth2fa.validFor',{time:fmtTime(timeLeft)})}
        </div>
        {(expired) &&
          <Button
            id="auth2faResend"
            variant="link"
            style={{padding:0}}
            disabled={busy}
            onClick={()=>onResend()}
          >
            {tx('auth2fa.resend')}
          </Button>
        }
      </Modal.Body>
      <Modal.Footer>
        <Button
          id="auth2faSubmit"
          disabled={(!codeOk) || (busy) || (expired)}
          onClick={submit}
        >
          {tx('enter.signIn')}
        </Button>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={()=>onCancel()}
        >
          {tx('common.cancel')}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

export default Auth2faModal;
