import { configure } from "@testing-library/react";

// The engine works on real files, which takes longer on a busy computer.
configure({ asyncUtilTimeout: 5000 });
