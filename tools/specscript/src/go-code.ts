// При раскладке уже напечатанных объявлений обрабатываем только код.
// В частности, s.clock в строке, JSON-теге или комментарии не является обращением к полю.
const nonCode = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|`[^`]*`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/g;

export function mapGoCode(text: string, change: (code: string) => string): string {
  return text.split(nonCode).map((part, i) => i % 2 ? part : change(part)).join('');
}

export const goCode = (text: string) => text.replace(nonCode, ' ');
