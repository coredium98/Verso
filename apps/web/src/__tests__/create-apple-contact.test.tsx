import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { splitInitialContactName } from "../components/CreateContactModal";
import { FaceTagModal } from "../components/FaceTagModal";
import { PeopleClusterBanner } from "../components/PeopleClusterBanner";
import { getCatalog } from "../i18n";
import type { CreateContactPayloadDTO, MediaMetadataDTO } from "../types/domain";

afterEach(() => {
  cleanup();
  delete window.webkit;
});

describe("Create Apple Contact directly from Verso (v1.10.0, zero mocks)", () => {
  it("splits initial names cleanly into given and family names", () => {
    expect(splitInitialContactName("Lise Tremblay")).toEqual({
      givenName: "Lise",
      familyName: "Tremblay",
    });
    expect(splitInitialContactName("Papa")).toEqual({
      givenName: "Papa",
      familyName: "",
    });
    expect(splitInitialContactName("  Marie-Claude  De La Cour ")).toEqual({
      givenName: "Marie-Claude",
      familyName: "De La Cour",
    });
  });

  it("creates an Apple Contact with face portrait crop directly from FaceTagModal when contact does not exist", async () => {
    const createdPayloads: CreateContactPayloadDTO[] = [];

    window.webkit = {
      messageHandlers: {
        verso: {
          async postMessage(message: unknown) {
            const req = message as { command: string; payload?: Record<string, unknown> };
            if (req.command === "searchContacts") {
              return JSON.stringify({ ok: true, data: [] });
            }
            if (req.command === "createContact") {
              const p = req.payload as unknown as CreateContactPayloadDTO;
              createdPayloads.push(p);
              return JSON.stringify({
                ok: true,
                data: {
                  created: true,
                  alreadyExists: false,
                  displayName: `${p.givenName} ${p.familyName ?? ""}`.trim(),
                  contactIdentifier: "cn-contact-001",
                  error: null,
                },
              });
            }
            return JSON.stringify({ ok: true, data: [] });
          },
        },
      },
    };

    const photo: MediaMetadataDTO = {
      filePath: "/archive/1995/lise.tif",
      filename: "lise.tif",
      mediaKind: "photo",
      fileSizeBytes: 2_048_000,
      modifiedAtUnixMs: 1_700_000_000_000,
      faceRegions: [
        {
          id: "face-1",
          name: "",
          x: 0.48,
          y: 0.35,
          width: 0.18,
          height: 0.22,
          source: "vision",
        },
      ],
      isCloudEvicted: false,
      metadataLoaded: true,
    };

    render(
      <FaceTagModal
        photo={photo}
        knownPeople={[]}
        language="fr"
        t={getCatalog("fr")}
        onClose={() => {}}
        onSave={async () => {}}
      />,
    );

    const t = getCatalog("fr");
    const nameInput = screen.getByPlaceholderText(t.faceModalNamePlaceholder);
    fireEvent.change(nameInput, { target: { value: "Lise Tremblay" } });

    const createBtn = await screen.findByTestId("face-modal-create-contact-btn");
    fireEvent.click(createBtn);

    const modal = await screen.findByTestId("create-contact-modal");
    expect(modal).toBeTruthy();

    expect((screen.getByTestId("create-contact-given-input") as HTMLInputElement).value).toBe(
      "Lise",
    );
    expect((screen.getByTestId("create-contact-family-input") as HTMLInputElement).value).toBe(
      "Tremblay",
    );

    fireEvent.change(screen.getByTestId("create-contact-nickname-input"), {
      target: { value: "Tante Lise" },
    });

    fireEvent.click(screen.getByTestId("create-contact-submit-btn"));

    await waitFor(() => {
      expect(createdPayloads.length).toBe(1);
    });
    expect(createdPayloads[0]).toMatchObject({
      givenName: "Lise",
      familyName: "Tremblay",
      nickname: "Tante Lise",
      photoFilePath: "/archive/1995/lise.tif",
      faceCrop: { x: 0.48, y: 0.35, width: 0.18, height: 0.22 },
    });
    expect(await screen.findByText(/Contact Apple « Lise Tremblay » créé/i)).toBeTruthy();
  });

  it("offers creating a missing Apple Contact inside PeopleClusterBanner unknown cluster naming", async () => {
    const createdPayloads: CreateContactPayloadDTO[] = [];

    const photo: MediaMetadataDTO = {
      filePath: "/archive/1995/oncle.tif",
      filename: "oncle.tif",
      mediaKind: "photo",
      fileSizeBytes: 1_500_000,
      modifiedAtUnixMs: 1_700_000_000_000,
      isCloudEvicted: false,
      metadataLoaded: true,
    };

    window.webkit = {
      messageHandlers: {
        verso: {
          async postMessage(message: unknown) {
            const req = message as { command: string; payload?: Record<string, unknown> };
            if (req.command === "analyzeFolderPeople") {
              return JSON.stringify({
                ok: true,
                data: {
                  engineName: "arcface-r100-ane",
                  isBiometricModelLoaded: true,
                  indexedPhotoCount: 1,
                  totalLocalPhotoCount: 1,
                  knownSuggestions: [],
                  unknownClusters: [
                    {
                      clusterID: "cluster-1",
                      distinctPhotoCount: 1,
                      averageSimilarityPct: 92,
                      faces: [
                        {
                          id: "f1",
                          dismissKey: "cluster:f1",
                          filePath: photo.filePath,
                          filename: photo.filename,
                          relativeFolder: "1995",
                          modifiedAtUnixMs: 1_700_000_000_000,
                          similarityPct: 92,
                          faceRegion: {
                            id: "f1",
                            name: "",
                            x: 0.5,
                            y: 0.4,
                            width: 0.2,
                            height: 0.2,
                            source: "arcface-r100-ane",
                          },
                        },
                      ],
                    },
                  ],
                },
              });
            }
            if (req.command === "searchContacts") {
              return JSON.stringify({ ok: true, data: [] });
            }
            if (req.command === "createContact") {
              const p = req.payload as unknown as CreateContactPayloadDTO;
              createdPayloads.push(p);
              return JSON.stringify({
                ok: true,
                data: {
                  created: true,
                  alreadyExists: false,
                  displayName: `${p.givenName} ${p.familyName ?? ""}`.trim(),
                  contactIdentifier: "cn-contact-002",
                  error: null,
                },
              });
            }
            return JSON.stringify({ ok: true, data: {} });
          },
        },
      },
    };

    const t = getCatalog("fr");
    render(
      <PeopleClusterBanner
        ruleID="rule-1"
        relativeSubfolderPath={null}
        items={[photo]}
        streamingMetadata={false}
        knownPeopleNames={[]}
        language="fr"
        t={t}
        variant="section"
        onQuickLook={() => {}}
        onBatchApplied={() => {}}
        onError={() => {}}
      />,
    );

    const whoBtn = await screen.findByText(t.peopleClusterWhoIsThis);
    fireEvent.click(whoBtn.closest("button") ?? whoBtn);

    const clusterInput = await screen.findByPlaceholderText(t.peopleClusterNamePlaceholder);
    fireEvent.focus(clusterInput);
    fireEvent.change(clusterInput, { target: { value: "Marc Gagnon" } });

    const createOption = await screen.findByTestId("cluster-create-contact-btn");
    fireEvent.mouseDown(createOption);

    const submitBtn = await screen.findByTestId("create-contact-submit-btn");
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(createdPayloads.length).toBe(1);
    });
    expect(createdPayloads[0].givenName).toBe("Marc");
    expect(createdPayloads[0].familyName).toBe("Gagnon");
    expect(createdPayloads[0].photoFilePath).toBe(photo.filePath);
  });
});
