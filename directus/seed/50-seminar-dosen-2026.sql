-- Local Directus only — published Seminar Dosen 2026 fixture.
--
-- This fixture exists so the migrated public route can be exercised locally.
-- It deliberately creates an immutable published revision; it is not a
-- production migration and must never be applied to staging/production.
-- Re-running setup does not replace a page that an editor has since changed.

BEGIN;

INSERT INTO directus_files
  (id, storage, filename_disk, filename_download, title, type, folder,
   filesize, width, height, description)
VALUES
  ('d2000000-0000-4000-8000-000000000001', 'local',
   'seminar-dosen-hero.png', 'hero-ai-sdlc.png',
   'Seminar Dosen — AI software development hero', 'image/png',
   '3141e283-12e9-478b-a262-bd74fde9012b',
   853933, 1470, 980, 'Seminar Dosen 2026 hero image.'),
  ('d2000000-0000-4000-8000-000000000002', 'local',
   'seminar-dosen-speaker.png', 'speaker-dr-sarwosri.png',
   'Dr. Sarwosri', 'image/png',
   '3141e283-12e9-478b-a262-bd74fde9012b',
   208400, 425, 428, 'Seminar Dosen 2026 speaker portrait.')
ON CONFLICT (id) DO NOTHING;

CREATE TEMP TABLE seminar_dosen_2026_blocks (blocks json) ON COMMIT DROP;
INSERT INTO seminar_dosen_2026_blocks (blocks)
VALUES ($json$[
  {
    "id": "seminar-dosen",
    "type": "seminarDosen",
    "version": 1,
    "props": {
      "content": {
        "breadcrumb": {
          "orgName": "HMTC Niat Baik",
          "divisionName": "Research and Technology"
        },
        "title": "Transforming Software Development with AI: From Requirements to Deployment",
        "summary": "Join Dr. Sarwosri, S.Kom., M.T., an esteemed Informatics lecturer and Software Engineering expert from ITS, as she explores the paradigm shift in the modern software development landscape.",
        "cta": { "href": "#seminar-registration", "label": "Register Now" },
        "heroImage": {
          "asset": "d2000000-0000-4000-8000-000000000001",
          "alt": "Code editor and AI assistant suggestion panel"
        },
        "speaker": {
          "name": "Dr. Sarwosri, S.Kom., M.T.",
          "title": "Head of Software Engineering Laboratory, ITS.",
          "description": "Dr. Sarwosri, S.Kom., M.T. is an Informatics lecturer at ITS specializing in Software Engineering, with expertise in Software Quality Measurement, Process Improvement, Ontology Modeling, and Software Cost Estimation.",
          "image": {
            "asset": "d2000000-0000-4000-8000-000000000002",
            "alt": "Dr. Sarwosri, S.Kom., M.T."
          },
          "badges": [
            "Informatics Lecturer @ ITS",
            "Head of Software Engineering Laboratory"
          ],
          "stats": [
            { "label": "Publications", "value": "47" },
            { "label": "Citations", "value": "112" }
          ]
        },
        "metaItems": [
          { "label": "Date", "value": "24 April 2026" },
          { "label": "Place", "value": "Online, Zoom Meeting" },
          { "label": "RSVP", "value": "Required" }
        ],
        "topics": [
          {
            "title": "Artificial Intelligence",
            "description": "The primary engine driving the transformation of manual tasks into automated, intelligent processes across the entire software ecosystem.",
            "iconKey": "brainCircuit"
          },
          {
            "title": "Software Development Life Cycle",
            "description": "The core framework being redefined, showing how AI integration accelerates the journey from initial requirements to final deployment.",
            "iconKey": "cog"
          },
          {
            "title": "Process Improvement",
            "description": "The ultimate goal: utilizing software quality metrics and AI to eliminate bottlenecks and elevate the standards of development workflows.",
            "iconKey": "refreshCcw"
          }
        ],
        "registration": {
          "id": "seminar-registration",
          "eyebrow": "Seminar Dosen",
          "title": "Secure Your Spot",
          "description": "Registration is mandatory to attend this session. Upon successful RSVP, the Zoom meeting link will be shown.",
          "fields": [
            { "id": "fullName", "label": "Full Name", "placeholder": "Laila S. Chudori" },
            { "id": "nrp", "label": "NRP", "placeholder": "50XXXXXXX" },
            { "id": "prodi", "label": "Prodi", "placeholder": "Teknik Informatika" },
            { "id": "email", "label": "Email", "placeholder": "emailkamu@email.com" }
          ],
          "submitLabel": "Daftar",
          "successMessage": "Pendaftaran diterima. Sampai jumpa di sesi seminar!",
          "rsvpClosesAt": "2026-04-24T23:59:59+07:00",
          "closedMessage": "RSVP Closed, thank you"
        }
      }
    }
  }
]$json$::json);

-- Create only when the target edition does not already exist. The stable id
-- lets the statements below distinguish this fixture from an editor's page.
INSERT INTO cms_pages
  (id, title, slug, page_type, department, proker, edition_year, blocks,
   excerpt, featured_image, seo_title, seo_description, status, user_created,
   date_created)
SELECT
  'd3000000-0000-4000-8000-000000000001',
  'Transforming Software Development with AI: From Requirements to Deployment',
  'seminar-dosen', 'event',
  '7870e406-aaef-430e-8df8-1c7f8d2b3682',
  '65242631-5141-44f6-b0d3-5022b7028c0c', 2026,
  seed.blocks,
  'Seminar Dosen membahas transformasi pengembangan perangkat lunak dengan AI.',
  'd2000000-0000-4000-8000-000000000001',
  'Seminar Dosen 2026 — Transforming Software Development with AI',
  'Join Dr. Sarwosri, S.Kom., M.T. to explore AI from software requirements to deployment.',
  'published', 'd0000000-0000-4000-8000-000000000001', now()
FROM seminar_dosen_2026_blocks AS seed
WHERE NOT EXISTS (
  SELECT 1 FROM cms_pages
  WHERE department = '7870e406-aaef-430e-8df8-1c7f8d2b3682'
    AND proker = '65242631-5141-44f6-b0d3-5022b7028c0c'
    AND edition_year = 2026
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO cms_page_revisions
  (id, page, revision_number, title, blocks, blocks_schema_version, excerpt,
   featured_image, seo_title, seo_description, change_note, author)
SELECT
  'd4000000-0000-4000-8000-000000000001', page.id, 1, page.title,
  seed.blocks, 1, page.excerpt, page.featured_image, page.seo_title,
  page.seo_description, 'Local Seminar Dosen 2026 seed',
  'd0000000-0000-4000-8000-000000000001'
FROM cms_pages AS page
CROSS JOIN seminar_dosen_2026_blocks AS seed
WHERE page.id = 'd3000000-0000-4000-8000-000000000001'
  AND NOT EXISTS (
    SELECT 1 FROM cms_page_revisions
    WHERE id = 'd4000000-0000-4000-8000-000000000001'
  )
ON CONFLICT (id) DO NOTHING;

UPDATE cms_pages
SET status = 'published',
    published_revision = 'd4000000-0000-4000-8000-000000000001',
    current_revision = 'd4000000-0000-4000-8000-000000000001',
    published_at = COALESCE(published_at, now()),
    published_by = COALESCE(published_by, 'd0000000-0000-4000-8000-000000000003')
WHERE id = 'd3000000-0000-4000-8000-000000000001'
  AND published_revision IS NULL
  AND EXISTS (
    SELECT 1 FROM cms_page_revisions
    WHERE id = 'd4000000-0000-4000-8000-000000000001'
      AND page = 'd3000000-0000-4000-8000-000000000001'
  );

COMMIT;
