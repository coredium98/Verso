import { fireEvent, screen, within } from "@testing-library/react";
import type { TodoKind } from "../types/domain";

/** Clicks the button of a row of the list "To do", once the row is there. */
export async function openTodoRow(id: TodoKind) {
  const row = await screen.findByTestId(`todo-row-${id}`);
  fireEvent.click(within(row).getAllByRole("button")[0]);
}
