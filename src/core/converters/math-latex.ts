/** Office (OMML) and MathML equations to LaTeX. Unknown constructs keep their text. */
import { kids } from '../xml';

const MAX_DEPTH = 64;

const COMMANDS = new Map(
  Object.entries({
    α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'epsilon', ζ: 'zeta', η: 'eta', θ: 'theta',
    κ: 'kappa', λ: 'lambda', μ: 'mu', ν: 'nu', ξ: 'xi', π: 'pi', ρ: 'rho', σ: 'sigma', τ: 'tau',
    φ: 'phi', χ: 'chi', ψ: 'psi', ω: 'omega', Γ: 'Gamma', Δ: 'Delta', Θ: 'Theta', Λ: 'Lambda',
    Π: 'Pi', Σ: 'Sigma', Φ: 'Phi', Ψ: 'Psi', Ω: 'Omega', '∑': 'sum', '∏': 'prod', '∫': 'int',
    '∮': 'oint', '∞': 'infty', '±': 'pm', '×': 'times', '÷': 'div', '·': 'cdot', '≤': 'leq',
    '≥': 'geq', '≠': 'neq', '≈': 'approx', '→': 'to', '∂': 'partial', '∇': 'nabla', '∈': 'in',
    '⋃': 'bigcup', '⋂': 'bigcap', '∀': 'forall', '∃': 'exists', '<': 'lt', '>': 'gt',
    '|': 'vert', '‖': 'Vert', '⟨': 'langle', '⟩': 'rangle', '⌊': 'lfloor', '⌋': 'rfloor',
    '⌈': 'lceil', '⌉': 'rceil',
  }),
);

/** Characters of a run as LaTeX. */
function chars(text: string): string {
  let out = '';
  for (const c of text) {
    const command = COMMANDS.get(c);
    if (command) out += `\\${command} `;
    else if (c === '\\') out += '\\backslash ';
    else if ('{}#$%&_'.includes(c)) out += `\\${c}`;
    else if (c === '^') out += '\\hat{}';
    else if (c === '~') out += '\\sim ';
    else if (c !== '\u2061' && c !== '\u2062') out += /\s/.test(c) ? ' ' : c;
  }
  return out;
}

const delimiter = (c: string) =>
  c === '' ? '.' : c === '{' || c === '}' ? `\\${c}` : chars(c).trim();

/** A script base needs braces unless it is a single character or command. */
const base = (s: string) => (/^(.|\\[a-zA-Z]+ ?)$/.test(s) ? s.trim() : `{${s.trim()}}`);
const script = (mark: '_' | '^', s: string) => (s.trim() ? `${mark}{${s.trim()}}` : '');

const FUNCTIONS = /^(sin|cos|tan|cot|sec|csc|sinh|cosh|tanh|log|ln|exp|lim|max|min|det)$/;
const ACCENTS = new Map(
  Object.entries({ '\u0302': 'hat', '\u0303': 'tilde', '\u0304': 'bar', '\u0305': 'bar', '\u20d7': 'vec', '\u0307': 'dot', '\u0308': 'ddot' }),
);

export function ommlToLatex(el: Element, depth = 0): string {
  if (depth > MAX_DEPTH) return chars(el.textContent ?? '');
  const name = el.localName;
  if (name === 't') return chars(el.textContent ?? '');
  if (name.endsWith('Pr')) return '';
  const all = () => kids(el).map((k) => ommlToLatex(k, depth + 1)).join('');
  const part = (child: string) => {
    const found = kids(el, child)[0];
    return found ? ommlToLatex(found, depth + 1) : '';
  };
  const property = (key: string, fallback: string) => {
    const props = kids(el, `${name}Pr`)[0];
    const found = props && kids(props, key)[0];
    return found ? (found.getAttribute('m:val') ?? '') : fallback;
  };
  switch (name) {
    case 'sSup':
      return base(part('e')) + script('^', part('sup'));
    case 'sSub':
      return base(part('e')) + script('_', part('sub'));
    case 'sSubSup':
      return base(part('e')) + script('_', part('sub')) + script('^', part('sup'));
    case 'sPre':
      return `{}${script('_', part('sub'))}${script('^', part('sup'))}${base(part('e'))}`;
    case 'f':
      return property('type', 'bar') === 'noBar'
        ? `{${part('num')} \\atop ${part('den')}}`
        : `\\frac{${part('num')}}{${part('den')}}`;
    case 'rad': {
      const degree = part('deg').trim();
      return `\\sqrt${degree ? `[${degree}]` : ''}{${part('e')}}`;
    }
    case 'nary': {
      const operator = chars(property('chr', '∫')).trim();
      return `${operator}${script('_', part('sub'))}${script('^', part('sup'))} ${part('e')}`;
    }
    case 'd': {
      const items = kids(el, 'e').map((e) => ommlToLatex(e, depth + 1));
      const between = chars(property('sepChr', '|')).trim();
      const open = delimiter(property('begChr', '('));
      const close = delimiter(property('endChr', ')'));
      return `\\left${open} ${items.join(` ${between} `)} \\right${close}`;
    }
    case 'func': {
      const fn = part('fName').trim();
      return `${FUNCTIONS.test(fn) ? `\\${fn}` : fn} ${part('e')}`;
    }
    case 'acc': {
      const accent = ACCENTS.get(property('chr', '\u0302'));
      return accent ? `\\${accent}{${part('e')}}` : part('e');
    }
    case 'bar':
      return `\\${property('pos', 'bot') === 'top' ? 'overline' : 'underline'}{${part('e')}}`;
    case 'limLow':
      return `${part('e')}${script('_', part('lim'))}`;
    case 'limUpp':
      return `${part('e')}${script('^', part('lim'))}`;
    case 'm':
      return `\\begin{matrix}${kids(el, 'mr')
        .map((row) => kids(row, 'e').map((e) => ommlToLatex(e, depth + 1)).join(' & '))
        .join(' \\\\ ')}\\end{matrix}`;
    default:
      return all();
  }
}

export function mathmlToLatex(el: Element, depth = 0): string {
  if (depth > MAX_DEPTH) return chars(el.textContent ?? '');
  const parts = kids(el);
  const at = (i: number) => (parts[i] ? mathmlToLatex(parts[i]!, depth + 1) : '');
  const all = () => parts.map((_, i) => at(i)).join('');
  switch (el.localName) {
    case 'annotation':
    case 'annotation-xml':
      return '';
    case 'msup':
      return base(at(0)) + script('^', at(1));
    case 'msub':
      return base(at(0)) + script('_', at(1));
    case 'msubsup':
    case 'munderover':
      return base(at(0)) + script('_', at(1)) + script('^', at(2));
    case 'munder':
      return base(at(0)) + script('_', at(1));
    case 'mover':
      return base(at(0)) + script('^', at(1));
    case 'mfrac':
      return `\\frac{${at(0)}}{${at(1)}}`;
    case 'msqrt':
      return `\\sqrt{${all()}}`;
    case 'mroot':
      return `\\sqrt[${at(1)}]{${at(0)}}`;
    case 'mtable':
      return `\\begin{matrix}${parts
        .map((row) => kids(row).map((cell) => mathmlToLatex(cell, depth + 1)).join(' & '))
        .join(' \\\\ ')}\\end{matrix}`;
    default:
      if (parts.length) return all();
      return chars((el.textContent ?? '').trim());
  }
}
