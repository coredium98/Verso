import { configure } from "@testing-library/react";

// The engine works on real files. A busy computer can need several seconds for one answer.
configure({ asyncUtilTimeout: 10_000 });
