import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { Providers } from "@/Providers";
import { createQueryClient } from "@/lib/api/queries";
import { routes } from "@/routes";

/** Renders the whole app at an address, so tests cover routing, data and markup together. */
export function renderApp(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const client = createQueryClient();
  render(
    <Providers client={client}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return { client, router, user: userEvent.setup() };
}
