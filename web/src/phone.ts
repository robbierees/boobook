/** True on a phone, upright or on its side: the same rule the styles use. */
export const PHONE = '(max-width: 700px), (max-height: 500px) and (max-width: 950px)';
export const onPhone = () => typeof matchMedia === 'function' && matchMedia(PHONE).matches;
