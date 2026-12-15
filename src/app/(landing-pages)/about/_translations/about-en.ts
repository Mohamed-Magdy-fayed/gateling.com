import type { LanguageMessages } from "@/features/core/i18n/lib";

export default {
    about: {
        hero: {
            // Was "Software Engineering & Product Design Studio" — the exact
            // string the homepage used as its title tag, so the two pages
            // competed for the same phrase. This H1 is now about who we are;
            // the homepage owns the commercial "custom software" term.
            title: "We Build Software That Solves Real Business Problems",
            description:
                "Gateling Solutions is a software company in Cairo, Egypt. We are the technical partner for small and mid-size businesses in Egypt and MENA: we build the custom system, automation or web app a business runs on, then stay on to run and improve it, so the owner doesn't have to manage the tech side.",
        },
        stats: {
            launches: {
                label: "Custom platforms launched",
                value: "10+ releases",
            },
            clients: {
                label: "Clients partnered with",
                value: "Small and mid-size businesses",
            },
            disciplines: {
                label: "Core disciplines",
                value: "Strategy | UX | Full-stack",
            },
            timeZones: {
                label: "Remote collaboration",
                value: "Across 4 time zones",
            },
            buildCycle: {
                label: "Typical build cycle",
                value: "4-8 week sprints",
            },
        },
        story: {
            title: "What we do",
            description:
                "We replace paper, spreadsheets and WhatsApp threads with one system built around how the business already works, in Arabic and English. Recent work: a reservation system for a two-branch dress-rental atelier that now runs more than 1,400 reservations and EGP 1.4M in payments a year and cut admin time by 70%, a booking and callout system for a family play cafe, a delivery app for smaller Egyptian towns, and enrollment systems for education centres with 500+ students.",
        },
        mission: {
            title: "Who we work with",
            description:
                "Owners and managers of growing businesses, such as retail shops, ateliers, cafes and restaurants, education centres and delivery services, who have outgrown their current tools and have no in-house tech team.",
        },
        vision: {
            title: "What to expect",
            description:
                "A free first call to understand how your business runs. Then a written plan and a quote based on what you actually need, a working system delivered in stages you can check, and support after launch. You can reach us by WhatsApp, email or a booked call.",
        },
        whyChooseUs: {
            title: "Why businesses choose us",
            exceptionalSupport: "We start from the most expensive manual step in your day, not from a feature list.",
            scalableSolutions: "Every system is bilingual, Arabic and English, and works on a phone.",
            userCentricInterface: "It connects to what you already use: WhatsApp, Paymob, Fawry and Egyptian e-invoicing.",
            comprehensiveToolset: "Results are measured: hours saved, mistakes removed, money collected.",
            costReduction: "One partner owns the tech side after launch, so you are never left with code nobody looks after.",
        },
        values: {
            title: "How we work",
            description:
                "From the first call to the system your team uses every day, we keep it clear, careful and measurable.",
            innovation: {
                title: "Product thinking",
                description:
                    "Translate raw ideas into clear roadmaps, user stories, and success metrics before a line of code is written.",
            },
            studentSuccess: {
                title: "Human-centered UX",
                description:
                    "Design flows that feel intuitive, brand-aligned, and accessible so every release earns trust from day one.",
            },
            operationalExcellence: {
                title: "Technical depth",
                description:
                    "Build scalable frontends and APIs with modern tooling, robust testing, and deployment-ready infrastructure.",
            },
            partnership: {
                title: "Transparent collaboration",
                description:
                    "Work as an embedded partner with weekly demos, async updates, and clear decisions at every milestone.",
            },
            integrity: {
                title: "Sustainable delivery",
                description:
                    "Favor maintainable architectures, clean documentation, and handoffs your in-house team can own confidently.",
            },
        },
        founder: {
            title: "Meet the founder behind the work",
            description:
                "Gateling Solutions was founded to bring the discipline of senior engineering and product strategy to teams that deserve a long-term partner, not just a contractor.",
            name: "Mohamed Magdy",
            role: "Founder & CEO, Gateling Solutions",
            bio: "Mohamed blends a product strategist's curiosity with an engineer's discipline. He has led cross-functional teams, audited legacy systems, and launched greenfield products across fintech, SaaS, and creator tooling.",
            journey: {
                title: "How a project runs",
                description:
                    "Every project starts with a free call, then a short written brief and a plan you can review. We build in stages with a weekly check-in, and the founder stays involved from the first call to launch and after it.",
            },
        },
        cta: {
            title: "Need a hands-on partner for your next release?",
            description:
                "Whether you are validating an idea or scaling an existing product, let's build a roadmap and ship something your users will love.",
            primaryButton: "Book a call",
            secondaryButton: "Browse projects",
        },
    },
} as const satisfies LanguageMessages;
