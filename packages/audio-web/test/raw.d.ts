// #170: Vite's «?raw» import (a file as text), for tests that read files of the repository.
declare module '*?raw' {
  const text: string;
  export default text;
}
