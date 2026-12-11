import React from 'react';
import { createRoot } from 'react-dom/client';
import { LanguageProvider, UserFormatProvider } from '@geotab/zenith';
import '../src/styles.css';
import { App } from './ui.jsx';

window.geotab = window.geotab || {};
window.geotab.addin = window.geotab.addin || {};
window.geotab.addin.fuelManager = function fuelManagerAddin() {
  let root;
  let api;
  let state;
  let update;
  return {
    initialize(myApi, myState, callback) {
      api = myApi;
      state = myState;
      root = createRoot(document.getElementById('fuelmanager-root'));
      root.render(<LanguageProvider language="pt-BR"><UserFormatProvider dateFormat="dd/MM/yyyy" timeFormat="HH:mm"><App api={api} state={state} register={(fn) => { update = fn; }} /></UserFormatProvider></LanguageProvider>);
      callback();
    },
    focus(myApi, myState) {
      api = myApi;
      state = myState;
      update?.(api, state);
    },
    blur() { update?.(api, state, true); }
  };
};
