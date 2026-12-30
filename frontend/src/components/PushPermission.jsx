import {useEffect,useRef,useState} from 'react';
import Button from 'react-bootstrap/Button';
import Modal from 'react-bootstrap/Modal';
import {modalExitProps} from './modalExitGuard.js';
import {FiBell} from 'react-icons/fi';
import usePushStore,{preparePush} from '../store/pwaInstallButton';
import {tx} from '../i18n.js';

const promptKey='pushPromptDismissed';
const shouldOffer=()=>{
  try {
    return sessionStorage.getItem(promptKey)!=='1';
  } catch (err) {
    return true;
  }
};

function PushPermission({showPushPrompt}) {
  const supported=usePushStore((state)=>state.isPushSupported);
  const permission=usePushStore((state)=>state.permission);
  const subscription=usePushStore((state)=>state.subscription);
  const loading=usePushStore((state)=>state.isLoading);
  const [open,setOpen]=useState(()=>(permission==='default') && (shouldOffer()));
  const [step,setStep]=useState('ask');
  const mounted=useRef(true);
  const waiting=(step==='waiting') || (step==='quiet');

  useEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false};
  },[]);

  useEffect(()=>{
    if (step==='waiting') {
      const timer=setTimeout(()=>setStep((s)=>(s==='waiting')?'quiet':s),3000);
      return ()=>clearTimeout(timer);
    }
  },[step]);

  const dismiss=()=>{
    setOpen(false);
    try {
      sessionStorage.setItem(promptKey,'1');
    } catch (err) {
      // Без хранилища выбор действует до перезагрузки.
    }
  };

  const requestNotifications=async ()=>{
    setOpen(true);
    if ((waiting) || (loading)) {
      // Повторно открываем подсказку, не дублируя системный запрос.
      return;
    }
    try {
      // Запрашиваем прямо в обработчике клика, до закрытия окна и любых ожиданий.
      const result=(Notification.permission==='default')?Notification.requestPermission():Notification.permission;
      setStep('waiting');
      const answer=await result;
      usePushStore.setState({permission:answer});
      if (answer!=='granted') {
        if (mounted.current) {
          setStep((answer==='denied')?'denied':'default');
        }
        return;
      }
      if (mounted.current) {
        setStep('connecting');
      }
      await preparePush();
      if (mounted.current) {
        if (usePushStore.getState().subscription) {
          dismiss();
        } else {
          setStep('failed');
        }
      }
    } catch (err) {
      if (mounted.current) {
        setStep('error');
      }
    }
  };

  if (!supported) {
    return null;
  }
  const blocked=permission==='denied';
  const hint={
    ask:'enter.pushPermission',
    waiting:'enter.pushWaiting',
    quiet:'enter.pushQuiet',
    default:'enter.pushQuiet',
    denied:'enter.pushDenied',
    error:'enter.pushError',
    connecting:'enter.pushConnecting',
    failed:'enter.pushFailed'
  }[step];
  return (
    <>
      <Modal
        {...modalExitProps}
        show={(showPushPrompt) && (open)}
        onHide={dismiss}
        centered
        aria-labelledby="push-prompt-title"
        aria-describedby="push-prompt-description"
      >
        <Modal.Header closeButton>
          <Modal.Title id="push-prompt-title">{tx('enter.pushTitle')}</Modal.Title>
        </Modal.Header>
        <Modal.Body id="push-prompt-description" aria-live="polite">{tx(hint)}</Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={dismiss}>{tx((blocked)?'common.close':'enter.notNow')}</Button>
          {(!blocked) && (!waiting) && (!loading) && (
            <Button onClick={requestNotifications}>
              {tx((step==='ask')?'aside.getNotifications':'enter.pushRetry')}
            </Button>
          )}
        </Modal.Footer>
      </Modal>
      {(!subscription) && (!loading) && (
        <button type="button" onClick={requestNotifications} title={tx((blocked)?'enter.pushDenied':'enter.pushPermission')}>
          <FiBell aria-hidden="true"/>{tx((blocked)?'enter.pushSettings':'aside.getNotifications')}
        </button>
      )}
    </>
  );
}

export default PushPermission;
