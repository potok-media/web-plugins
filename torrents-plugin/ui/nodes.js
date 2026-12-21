import { PotokSDK } from 'potok-sdk';

export function node(type, className, props, ...children) {
  return PotokSDK.ui.node(type, {className, ...props}, children.flat().filter(Boolean));
}
export const col = (cls, ...children) => node('VStack', cls, {spacing:0}, ...children);
export const row = (cls, ...children) => node('HStack', cls, {spacing:0}, ...children);
export const text = (cls, value) => node('Text', cls, {text:String(value)});
export const heading = (cls, value, level = 1) => node('Heading', cls, {text:value, level});
export const image = (cls, src, alt = '') => src && node('Image', cls, {src, alt, fit:'cover'});
export const button = (id, cls, label, onClick, icon, disabled = false) =>
  node('Button', cls, {id, text:label, variant:/filter-btn-trigger|stream-empty-retry/.test(cls) ? 'glass' : 'ghost', icon, disabled, onClick});
export const iconButton = (id, cls, icon, label, onClick, disabled = false) =>
  node('IconButton', cls, {id, icon, label, disabled, onClick});
