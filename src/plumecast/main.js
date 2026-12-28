import { createPlumeCastApplication } from './app.js';

const application = createPlumeCastApplication();

application.start().catch((error) => {
  console.error('PlumeCast could not start:', error);
  const status = document.getElementById('pc-loading-text');
  if (status) status.textContent = `PlumeCast could not start: ${error?.message || error}`;
});

export { application };
