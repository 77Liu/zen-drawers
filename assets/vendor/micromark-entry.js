import {parse, postprocess, preprocess} from 'micromark';
import {gfm} from 'micromark-extension-gfm';
const extensions = [gfm()];
export function tokens(markdown) {
  return postprocess(parse({extensions}).document().write(preprocess()(markdown, undefined, true)));
}
