import { fireEvent, screen, within } from "@testing-library/react";
import type { TodoRowID } from "../utils/todoRows";

/** Clicks the button of a row of the list "To do", once the row is there. */
export async function openTodoRow(id: TodoRowID) {
  const row = await screen.findByTestId(`todo-row-${id}`);
  fireEvent.click(within(row).getAllByRole("button")[0]);
}
