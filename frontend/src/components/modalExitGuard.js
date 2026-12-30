// В react-bootstrap v1 (dom-helpers/transitionEnd) всплывающий transitionend дочернего элемента
// (.btn, .modal-dialog) снимает резервный таймер emulateTransitionEnd, но игнорируется в
// transitionEndListener (e.target !== element). Если собственный transitionend модалки не пришёл,
// она зависает в DOM с opacity:0, aria-modal="true" и блокирует страницу (body.modal-open, #root[aria-hidden]).
const exitTimers=new WeakMap();

const clearExitTimer=(node)=>{
  if (!node) {
    return;
  }
  const timer=exitTimers.get(node);
  if (timer!==undefined) {
    clearTimeout(timer);
    exitTimers.delete(node);
  }
};

const onModalExiting=(node)=>{
  if (!node) {
    return;
  }
  clearExitTimer(node);
  exitTimers.set(node,setTimeout(()=>{
    exitTimers.delete(node);
    if ((node.isConnected) && (!node.classList.contains('show'))) {
      node.dispatchEvent(new Event('transitionend',{bubbles:false}));
    }
  },300));
};

export const modalExitProps={
  onEnter:clearExitTimer,
  onExiting:onModalExiting,
  onExited:clearExitTimer
};
