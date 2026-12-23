import {mountPilot} from './checklist-c1-view.mjs';
mountPilot(document.getElementById('checklist-pilot'),new URL(location.href).searchParams.get('scenario'));
document.documentElement.dataset.c1Mounted='true';
