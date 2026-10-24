// TRACK B. Presence: the camera may run only while the Translate/Teach screen is showing AND the tab is visible
// AND the current mode needs it. Pure; main.js applies the answer.
import { needsApp } from './router.js';
import { needsCamera } from './mode.js';

// Fail closed: anything unknown (no route, no visibility info) means "camera off".
export const cameraWanted = ({ route, mode, teaching = false, visible } = {}) =>
  needsApp(route) && visible === true && needsCamera(mode, teaching === true);

// Speech recognition is only allowed on the Translate/Teach screen with the tab in view.
export const micAllowed = ({ route, visible } = {}) => needsApp(route) && visible === true;
