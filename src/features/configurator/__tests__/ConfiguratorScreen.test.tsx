import React from "react";
import { Alert, AlertButton } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
// eslint-disable-next-line no-restricted-imports -- screen lives in app/, no @/ alias available
import ConfiguratorScreen from "../../../../app/(app)/(tabs)/(products)/configurator";
import { createOrder } from "@/features/orders/api";
import { useConfiguratorSnapshotStore } from "@/stores/configuratorSnapshotStore";
import { useConfiguratorStore } from "@/stores/configuratorStore";
import { Fabric, Product, ProductOption } from "@/types";

/**
 * Express checkout vs. the saved draft (issue #49).
 *
 * The rule: a draft is deleted only once the order really exists. If the
 * order fails, the customer must be able to retry without losing anything.
 *
 * WHY A COMPONENT TEST INSTEAD OF MAESTRO:
 * An E2E run would create a real order every time, and has no clean way to
 * make the server fail. Only the API call and catalog data are faked here;
 * the stores and the useCreateOrder mutation are real, because the bug we
 * are guarding against lives in how those work together.
 */

const mockReplace = jest.fn();

jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual(
    "@react-native-async-storage/async-storage/jest/async-storage-mock",
  ),
);

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ productId: "product-1", resume: "1" }),
  useRouter: () => ({ replace: mockReplace, back: jest.fn() }),
}));

jest.mock("@/hooks/useSession", () => ({
  useSession: () => ({ session: { user: { id: "user-1" } }, isLoading: false }),
}));

jest.mock("@/features/orders/api", () => ({ createOrder: jest.fn() }));

const timestamps = { created_at: "2026-01-01", updated_at: "2026-01-01" };

// Names start with "mock" so Jest lets the hoisted jest.mock factory use them
const mockProduct: Product = {
  id: "product-1",
  name: "Trousers",
  description: null,
  base_price: 10000,
  image_url: null,
  option_groups: ["fit_style"],
  fabric_meters: 2,
  available: true,
  ...timestamps,
};

const mockFabric: Fabric = {
  id: "fabric-1",
  name: "Black Wool Crepe",
  description: null,
  image_url: "https://example.com/fabric.jpg",
  price_per_meter: 5000,
  color_tags: ["black"],
  available: true,
  ...timestamps,
};

const mockOption: ProductOption = {
  id: "option-1",
  product_id: "product-1",
  option_group: "fit_style",
  name: "Slim Fit",
  description: null,
  image_url: null,
  price_modifier: 0,
  available: true,
  ...timestamps,
};

const mockGroupedOptions = { fit_style: [mockOption] };

jest.mock("@/features/catalog/hooks", () => ({
  useProduct: () => ({ data: mockProduct, isLoading: false }),
  useProductOptions: () => ({ data: mockGroupedOptions, isLoading: false }),
  useFabric: () => ({ data: mockFabric, isSuccess: true, isError: false }),
  // Only the fabric step uses this; these tests stay on the review step
  useFabrics: () => ({ data: [mockFabric], isLoading: false }),
}));

const mockCreateOrder = createOrder as jest.Mock;
let alertSpy: jest.SpyInstance;
let queryClient: QueryClient;

const savedDraft = () =>
  useConfiguratorSnapshotStore.getState().snapshots["product-1"];

const renderScreen = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <ConfiguratorScreen />
    </QueryClientProvider>,
  );

/** Taps "Place order now", then "Place Order" in the confirmation dialog. */
const placeOrder = async (screen: ReturnType<typeof renderScreen>) => {
  fireEvent.press(screen.getByLabelText("Place order now"));
  const [title, , buttons] = alertSpy.mock.calls.at(-1) as [
    string,
    string,
    AlertButton[],
  ];
  expect(title).toBe("Place Order");
  await act(async () => {
    buttons.find((b) => b.text === "Place Order")?.onPress?.();
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  // gcTime Infinity: no cleanup timers left running after the test ends
  queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false, gcTime: Infinity } },
  });
  useConfiguratorStore.getState().reset();
  // A finished draft, resumed straight onto the review step
  useConfiguratorSnapshotStore.setState({
    hasHydrated: true,
    snapshots: {
      "product-1": {
        fabricId: "fabric-1",
        selectedOptionIds: { fit_style: "option-1" },
        currentStep: 2,
        customerNotes: "Longer inseam",
        savedAt: 1,
      },
    },
  });
});

afterEach(() => {
  alertSpy.mockRestore();
  queryClient.clear();
});

describe("ConfiguratorScreen — placing an order from a saved draft", () => {
  it("deletes the draft when the order succeeds, and leaving doesn't bring it back", async () => {
    mockCreateOrder.mockResolvedValue({ id: "order-1" });
    const screen = renderScreen();

    await placeOrder(screen);

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith("/order-success"),
    );
    expect(mockCreateOrder).toHaveBeenCalledTimes(1);
    expect(savedDraft()).toBeUndefined();

    // Unmounting normally saves a draft; a used one must not be re-saved
    screen.unmount();
    expect(savedDraft()).toBeUndefined();
  });

  it("keeps the draft when the order fails, so the customer can retry", async () => {
    mockCreateOrder.mockRejectedValueOnce(new Error("Network request failed"));
    const screen = renderScreen();

    await placeOrder(screen);

    await waitFor(() =>
      expect(alertSpy).toHaveBeenCalledWith(
        "Order Failed",
        "Could not place your order. Please try again.",
      ),
    );
    expect(mockReplace).not.toHaveBeenCalled();
    expect(savedDraft()).toBeDefined();
    // Still on the review step with every selection in place
    expect(
      screen.getByLabelText("Edit fabric selection: Black Wool Crepe"),
    ).toBeTruthy();
    expect(screen.getByLabelText("Edit Fit Style: Slim Fit")).toBeTruthy();

    // Retrying sends the same configuration, and this time uses up the draft
    mockCreateOrder.mockResolvedValueOnce({ id: "order-1" });
    await placeOrder(screen);
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith("/order-success"),
    );
    expect(mockCreateOrder.mock.calls[1][0]).toEqual(
      mockCreateOrder.mock.calls[0][0],
    );
    expect(savedDraft()).toBeUndefined();
  });

  it("still has the draft after a failed order if the customer leaves", async () => {
    mockCreateOrder.mockRejectedValue(new Error("Network request failed"));
    const screen = renderScreen();

    await placeOrder(screen);
    await waitFor(() =>
      expect(alertSpy).toHaveBeenCalledWith("Order Failed", expect.anything()),
    );
    screen.unmount();

    expect(savedDraft()).toMatchObject({
      fabricId: "fabric-1",
      selectedOptionIds: { fit_style: "option-1" },
      currentStep: 2,
      customerNotes: "Longer inseam",
    });
  });
});
