"""
ChronosAI College Presentation Deck Builder
Generates a 16-slide widescreen (16:9) PowerPoint presentation (.pptx)
for the Minor Project Defense at Sagar Institute of Science, Technology and Research (SISTec-R), Ratibad, Bhopal.

Team Members:
1. Syed Adnan Hussaini
2. Ayush Soni
3. Raj Soni
4. Bhoomi Arya
"""

import os
import pptx
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.shapes import MSO_SHAPE

# ---------------------------------------------------------------------------
# COLOR PALETTE TOKENS
# ---------------------------------------------------------------------------
# Dark Theme (Obsidian & Navy)
BG_DARK = RGBColor(10, 15, 29)          # #0A0F1D
CARD_DARK = RGBColor(18, 25, 44)        # #12192C
CARD_DARK_BORDER = RGBColor(35, 47, 78) # #232F4E
TEXT_DARK_TITLE = RGBColor(248, 250, 252) # #F8FAFC
TEXT_DARK_BODY = RGBColor(203, 213, 225)  # #CBD5E1
TEXT_DARK_MUTED = RGBColor(148, 163, 184) # #94A3B8

# Light Theme (Clean Pearl & Slate)
BG_LIGHT = RGBColor(248, 250, 252)       # #F8FAFC
CARD_LIGHT = RGBColor(255, 255, 255)     # #FFFFFF
CARD_LIGHT_BORDER = RGBColor(226, 232, 240) # #E2E8F0
TEXT_LIGHT_TITLE = RGBColor(15, 23, 42)  # #0F172A
TEXT_LIGHT_BODY = RGBColor(51, 65, 85)   # #334155
TEXT_LIGHT_MUTED = RGBColor(100, 116, 139) # #64748B

# Brand & Accent Tokens
ACCENT_BLUE = RGBColor(37, 99, 235)     # #2563EB Royal Blue
ACCENT_CYAN = RGBColor(14, 165, 233)    # #0EA5E9 Sky Cyan
ACCENT_EMERALD = RGBColor(16, 185, 129) # #10B981 Emerald
ACCENT_AMBER = RGBColor(245, 158, 11)   # #F59E0B Amber
ACCENT_PURPLE = RGBColor(124, 58, 237)  # #7C3AED Purple
PILL_BG_LIGHT = RGBColor(238, 242, 255) # #EEF2FF
PILL_BORDER_LIGHT = RGBColor(199, 210, 254) # #C7D2FE

FONT_HEADING = "Segoe UI"
FONT_BODY = "Segoe UI"
FONT_MONO = "Consolas"

# ---------------------------------------------------------------------------
# CORE HELPER FUNCTIONS
# ---------------------------------------------------------------------------
def set_shape_flat(shape, fill_color, line_color=None, line_width=1):
    """Fills a shape with a solid color and optional border."""
    shape.fill.solid()
    shape.fill.fore_color.rgb = fill_color
    if line_color:
        shape.line.color.rgb = line_color
        shape.line.width = Pt(line_width)
    else:
        shape.line.fill.background()

def create_card(slide, left, top, width, height, is_dark=False, border_color=None, bg_color=None):
    """Creates a stylized background card container."""
    card = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, left, top, width, height)
    fill = bg_color if bg_color else (CARD_DARK if is_dark else CARD_LIGHT)
    border = border_color if border_color else (CARD_DARK_BORDER if is_dark else CARD_LIGHT_BORDER)
    set_shape_flat(card, fill, border, line_width=1)
    return card

def add_header(slide, category, title, subtitle, is_dark=False):
    """Standard header across slides with tag, title, subtitle, and institutional mark."""
    # Top Category Tag / Kicker
    kicker_box = slide.shapes.add_textbox(Inches(0.8), Inches(0.42), Inches(7.5), Inches(0.3))
    tf_k = kicker_box.text_frame
    tf_k.word_wrap = True
    tf_k.margin_left = tf_k.margin_top = tf_k.margin_right = tf_k.margin_bottom = 0
    p_k = tf_k.paragraphs[0]
    p_k.text = category.upper()
    p_k.font.name = FONT_HEADING
    p_k.font.size = Pt(9.5)
    p_k.font.bold = True
    p_k.font.color.rgb = ACCENT_CYAN if is_dark else ACCENT_BLUE

    # Institutional Kicker (Right aligned)
    inst_box = slide.shapes.add_textbox(Inches(8.3), Inches(0.42), Inches(4.2), Inches(0.3))
    tf_i = inst_box.text_frame
    tf_i.word_wrap = True
    tf_i.margin_left = tf_i.margin_top = tf_i.margin_right = tf_i.margin_bottom = 0
    p_i = tf_i.paragraphs[0]
    p_i.alignment = PP_ALIGN.RIGHT
    p_i.text = "SISTec-R, BHOPAL • DEPT. OF CSE"
    p_i.font.name = FONT_HEADING
    p_i.font.size = Pt(8.5)
    p_i.font.bold = True
    p_i.font.color.rgb = TEXT_DARK_MUTED if is_dark else TEXT_LIGHT_MUTED

    # Title & Subtitle Box
    title_box = slide.shapes.add_textbox(Inches(0.8), Inches(0.72), Inches(11.733), Inches(0.85))
    tf_t = title_box.text_frame
    tf_t.word_wrap = True
    tf_t.margin_left = tf_t.margin_top = tf_t.margin_right = tf_t.margin_bottom = 0
    
    p_t = tf_t.paragraphs[0]
    p_t.text = title
    p_t.font.name = FONT_HEADING
    p_t.font.size = Pt(21)
    p_t.font.bold = True
    p_t.font.color.rgb = TEXT_DARK_TITLE if is_dark else TEXT_LIGHT_TITLE
    
    p_s = tf_t.add_paragraph()
    p_s.text = subtitle
    p_s.font.name = FONT_BODY
    p_s.font.size = Pt(11)
    p_s.font.color.rgb = TEXT_DARK_MUTED if is_dark else TEXT_LIGHT_MUTED
    p_s.space_before = Pt(3)

def add_footer(slide, current_page, total_pages=16, is_dark=False):
    """Standard footer rail across slides."""
    # Horizontal rule
    rule = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0.8), Inches(7.05), Inches(11.733), Inches(0.015))
    set_shape_flat(rule, CARD_DARK_BORDER if is_dark else CARD_LIGHT_BORDER)

    # Footer Text Box
    footer_box = slide.shapes.add_textbox(Inches(0.8), Inches(7.12), Inches(11.733), Inches(0.3))
    tf_f = footer_box.text_frame
    tf_f.word_wrap = True
    tf_f.margin_left = tf_f.margin_top = tf_f.margin_right = tf_f.margin_bottom = 0
    
    p_l = tf_f.paragraphs[0]
    p_l.text = "ChronosAI Academic Operating System  |  Sagar Institute of Science, Technology and Research (SISTec-R), Ratibad, Bhopal"
    p_l.font.name = FONT_BODY
    p_l.font.size = Pt(8.5)
    p_l.font.color.rgb = TEXT_DARK_MUTED if is_dark else TEXT_LIGHT_MUTED

    # Team & Page Number Box (Right)
    right_box = slide.shapes.add_textbox(Inches(8.5), Inches(7.12), Inches(4.033), Inches(0.3))
    tf_r = right_box.text_frame
    tf_r.word_wrap = True
    tf_r.margin_left = tf_r.margin_top = tf_r.margin_right = tf_r.margin_bottom = 0
    p_r = tf_r.paragraphs[0]
    p_r.alignment = PP_ALIGN.RIGHT
    p_r.text = f"Team: Adnan, Ayush, Raj, Bhoomi  •  Slide {current_page} of {total_pages}"
    p_r.font.name = FONT_HEADING
    p_r.font.size = Pt(8.5)
    p_r.font.bold = True
    p_r.font.color.rgb = ACCENT_CYAN if is_dark else ACCENT_BLUE

def add_stat_plinth(slide, left, top, width, height, number_str, label_str, subtext_str="", is_dark=False, accent_color=ACCENT_BLUE):
    """Adds an executive metric plinth."""
    create_card(slide, left, top, width, height, is_dark=is_dark)
    
    # Text container inside plinth
    tb = slide.shapes.add_textbox(left + Inches(0.12), top + Inches(0.1), width - Inches(0.24), height - Inches(0.2))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = tf.margin_top = tf.margin_right = tf.margin_bottom = 0
    
    p_n = tf.paragraphs[0]
    p_n.alignment = PP_ALIGN.CENTER
    p_n.text = number_str
    p_n.font.name = FONT_MONO
    p_n.font.size = Pt(22)
    p_n.font.bold = True
    p_n.font.color.rgb = accent_color
    
    p_l = tf.add_paragraph()
    p_l.alignment = PP_ALIGN.CENTER
    p_l.text = label_str.upper()
    p_l.font.name = FONT_HEADING
    p_l.font.size = Pt(8.5)
    p_l.font.bold = True
    p_l.font.color.rgb = TEXT_DARK_TITLE if is_dark else TEXT_LIGHT_TITLE
    p_l.space_before = Pt(2)
    
    if subtext_str:
        p_s = tf.add_paragraph()
        p_s.alignment = PP_ALIGN.CENTER
        p_s.text = subtext_str
        p_s.font.name = FONT_BODY
        p_s.font.size = Pt(7.5)
        p_s.font.color.rgb = TEXT_DARK_MUTED if is_dark else TEXT_LIGHT_MUTED
        p_s.space_before = Pt(1)

def style_table_cell(cell, text, is_header=False, is_dark=False, text_color=None, bold=False, font_size=9, align=PP_ALIGN.LEFT):
    """Applies clean styling and vertical centering to a table cell."""
    cell.vertical_anchor = MSO_ANCHOR.MIDDLE
    cell.margin_left = Inches(0.1)
    cell.margin_right = Inches(0.1)
    cell.margin_top = Inches(0.06)
    cell.margin_bottom = Inches(0.06)
    
    tf = cell.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = align
    p.text = text
    p.font.name = FONT_HEADING if is_header else FONT_BODY
    p.font.size = Pt(font_size)
    p.font.bold = is_header or bold
    
    if is_header:
        cell.fill.solid()
        cell.fill.fore_color.rgb = RGBColor(30, 41, 59) if is_dark else RGBColor(15, 23, 42)
        p.font.color.rgb = RGBColor(255, 255, 255)
    else:
        if text_color:
            p.font.color.rgb = text_color
        else:
            p.font.color.rgb = TEXT_DARK_BODY if is_dark else TEXT_LIGHT_BODY

# ---------------------------------------------------------------------------
# SLIDE BUILDERS (1 to 16)
# ---------------------------------------------------------------------------

def build_slide_1_title(prs):
    """Slide 1: Professional Dark Cover & Showcase Title"""
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    bg = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, prs.slide_height)
    set_shape_flat(bg, BG_DARK)

    # Top Institutional Band
    inst_card = create_card(slide, Inches(0.8), Inches(0.55), Inches(11.733), Inches(0.85), is_dark=True, bg_color=CARD_DARK)
    tb_inst = slide.shapes.add_textbox(Inches(1.0), Inches(0.62), Inches(11.333), Inches(0.7))
    tf_inst = tb_inst.text_frame
    tf_inst.word_wrap = True
    
    p1 = tf_inst.paragraphs[0]
    p1.alignment = PP_ALIGN.CENTER
    p1.text = "SAGAR INSTITUTE OF SCIENCE, TECHNOLOGY AND RESEARCH (SISTEC-R), BHOPAL"
    p1.font.name = FONT_HEADING
    p1.font.size = Pt(13)
    p1.font.bold = True
    p1.font.color.rgb = RGBColor(255, 255, 255)
    
    p2 = tf_inst.add_paragraph()
    p2.alignment = PP_ALIGN.CENTER
    p2.text = "DEPARTMENT OF COMPUTER SCIENCE & ENGINEERING  •  BACHELOR OF TECHNOLOGY (B.TECH)"
    p2.font.name = FONT_HEADING
    p2.font.size = Pt(9.5)
    p2.font.bold = True
    p2.font.color.rgb = ACCENT_CYAN
    p2.space_before = Pt(2)

    # Main Project Card
    main_card = create_card(slide, Inches(0.8), Inches(1.6), Inches(11.733), Inches(3.3), is_dark=True)
    
    # Project Logo on the Left of Main Card
    logo_path = "logo for minor project.jpg"
    if os.path.exists(logo_path):
        slide.shapes.add_picture(logo_path, Inches(1.15), Inches(1.85), Inches(2.8), Inches(1.56))

    # Title & Description Box on the Right
    tb_title = slide.shapes.add_textbox(Inches(4.2), Inches(1.8), Inches(7.9), Inches(2.8))
    tf_title = tb_title.text_frame
    tf_title.word_wrap = True
    
    p_eval = tf_title.paragraphs[0]
    p_eval.text = "MINOR PROJECT DEFENSE & EVALUATION  •  ACADEMIC YEAR 2025–2026"
    p_eval.font.name = FONT_HEADING
    p_eval.font.size = Pt(9.5)
    p_eval.font.bold = True
    p_eval.font.color.rgb = ACCENT_AMBER
    
    p_t = tf_title.add_paragraph()
    p_t.text = "CHRONOSAI"
    p_t.font.name = FONT_HEADING
    p_t.font.size = Pt(36)
    p_t.font.bold = True
    p_t.font.color.rgb = TEXT_DARK_TITLE
    p_t.space_before = Pt(3)
    
    p_sub = tf_title.add_paragraph()
    p_sub.text = "Autonomous Multi-Tenant Academic Timetable Operating System & Constraint Satisfaction Optimization Engine"
    p_sub.font.name = FONT_BODY
    p_sub.font.size = Pt(13)
    p_sub.font.color.rgb = TEXT_DARK_BODY
    p_sub.space_before = Pt(4)

    # Badges line
    badges_tb = slide.shapes.add_textbox(Inches(1.15), Inches(3.85), Inches(11.0), Inches(0.8))
    tf_b = badges_tb.text_frame
    tf_b.word_wrap = True
    p_b = tf_b.paragraphs[0]
    p_b.text = "CORE PILLARS:  Google OR-Tools CP-SAT  |  100% Zero-Clash Guarantee  |  Multi-Tenant SaaS  |  Autonomous Disruption Engine  |  Publication PDF Wall Charts"
    p_b.font.name = FONT_MONO
    p_b.font.size = Pt(9.5)
    p_b.font.bold = True
    p_b.font.color.rgb = ACCENT_CYAN

    # Team Members Section (Grid of 4 Plinths)
    team_names = [
        ("SYED ADNAN HUSSAINI", "System Architecture & Solver Core"),
        ("AYUSH SONI", "Full-Stack & Tenancy Engine"),
        ("RAJ SONI", "Mathematical Modeling & Optimization"),
        ("BHOOMI ARYA", "Frontend Matrix & Vector Exporter")
    ]
    card_w = Inches(2.78)
    card_gap = Inches(0.2)
    start_x = Inches(0.8)
    top_y = Inches(5.1)
    
    for i, (name, role) in enumerate(team_names):
        cur_x = start_x + i * (card_w + card_gap)
        create_card(slide, cur_x, top_y, card_w, Inches(1.5), is_dark=True, bg_color=CARD_DARK)
        
        tb_m = slide.shapes.add_textbox(cur_x + Inches(0.12), top_y + Inches(0.15), card_w - Inches(0.24), Inches(1.2))
        tf_m = tb_m.text_frame
        tf_m.word_wrap = True
        
        p_num = tf_m.paragraphs[0]
        p_num.text = f"CANDIDATE 0{i+1}"
        p_num.font.name = FONT_HEADING
        p_num.font.size = Pt(8)
        p_num.font.bold = True
        p_num.font.color.rgb = ACCENT_CYAN
        
        p_nm = tf_m.add_paragraph()
        p_nm.text = name
        p_nm.font.name = FONT_HEADING
        p_nm.font.size = Pt(11)
        p_nm.font.bold = True
        p_nm.font.color.rgb = TEXT_DARK_TITLE
        p_nm.space_before = Pt(2)
        
        p_rl = tf_m.add_paragraph()
        p_rl.text = role
        p_rl.font.name = FONT_BODY
        p_rl.font.size = Pt(8.5)
        p_rl.font.color.rgb = TEXT_DARK_MUTED
        p_rl.space_before = Pt(2)

    # Slide 1 Footer
    foot = slide.shapes.add_textbox(Inches(0.8), Inches(6.85), Inches(11.733), Inches(0.35))
    tf_f = foot.text_frame
    p_f = tf_f.paragraphs[0]
    p_f.alignment = PP_ALIGN.CENTER
    p_f.text = "Sagar Institute of Science, Technology and Research (SISTec-R), Ratibad, Bhopal  •  B.Tech Minor Project Presentation"
    p_f.font.name = FONT_BODY
    p_f.font.size = Pt(8.5)
    p_f.font.color.rgb = TEXT_DARK_MUTED

def build_slide_2_exec_summary(prs):
    """Slide 2: Executive Summary & Project Vision"""
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    bg = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, prs.slide_height)
    set_shape_flat(bg, BG_LIGHT)
    
    add_header(slide, "01. Executive Summary & Vision",
               "Automating the Academic Engine: From Manual Chaos to Mathematical Proof",
               "Colleges waste hundreds of administrative hours building fragile timetables that collapse on the first faculty absence.")
    add_footer(slide, 2)

    # 3 Main Pillars
    col_w = Inches(3.75)
    gap = Inches(0.24)
    start_x = Inches(0.8)
    top_y = Inches(1.8)
    card_h = Inches(3.4)

    pillars = [
        ("The Status Quo Dilemma",
         "Manual Spreadsheet Crisis",
         [("Combinatorial Impossibility", "Coordinating 500+ sessions, 70+ faculty, 30+ halls, and diverse lab blocks exceeds human cognitive ability."),
          ("Hidden Collisions", "Double-booked educators, room capacity overflows, and fragmented lunch-recess classes go unnoticed until semester week 1."),
          ("Administrative Burnout", "Department chairs spend 2-3 weeks in spreadsheets every semester negotiating faculty clashes.")]),
        ("The ChronosAI Solution",
         "Boolean Constraint Programming",
         [("Google OR-Tools CP-SAT", "Translates all institutional rules into Boolean satisfiability clauses, solving the full campus in under 5 seconds."),
          ("100% Collision-Free Guarantee", "Mathematically proves zero educator conflicts, zero venue overlaps, and zero cohort double-bookings."),
          ("Multi-Tenant Cloud OS", "Logical isolation via AsyncLocalStorage and Mongoose scoping, built for modern collegiate multi-department SaaS.")]),
        ("Disruption Resilience",
         "Autonomous Self-Healing",
         [("Real-Time Disruption Engine", "Instantly handles sudden faculty medical leave, conference travel, or venue maintenance with zero human chaos."),
          ("≥ 97.4% Schedule Retention", "Minimal-perturbation graph search swaps or substitutes qualified peers without reshuffling unaffected classes."),
          ("Publication-Ready Artifacts", "Generates official A4 landscape vector PDF wall charts with Dean signatures and UTF-8 BOM CSV feeds.")])
    ]

    for i, (tag, header, items) in enumerate(pillars):
        x = start_x + i * (col_w + gap)
        create_card(slide, x, top_y, col_w, card_h)
        
        tb = slide.shapes.add_textbox(x + Inches(0.2), top_y + Inches(0.2), col_w - Inches(0.4), card_h - Inches(0.4))
        tf = tb.text_frame
        tf.word_wrap = True
        
        p_tag = tf.paragraphs[0]
        p_tag.text = tag.upper()
        p_tag.font.name = FONT_HEADING
        p_tag.font.size = Pt(8.5)
        p_tag.font.bold = True
        p_tag.font.color.rgb = ACCENT_BLUE
        
        p_h = tf.add_paragraph()
        p_h.text = header
        p_h.font.name = FONT_HEADING
        p_h.font.size = Pt(13)
        p_h.font.bold = True
        p_h.font.color.rgb = TEXT_LIGHT_TITLE
        p_h.space_before = Pt(2)
        p_h.space_after = Pt(6)
        
        for item_t, item_b in items:
            p_it = tf.add_paragraph()
            p_it.text = f"• {item_t}: "
            p_it.font.name = FONT_HEADING
            p_it.font.size = Pt(9.5)
            p_it.font.bold = True
            p_it.font.color.rgb = TEXT_LIGHT_TITLE
            p_it.space_before = Pt(4)
            
            run = p_it.add_run()
            run.text = item_b
            run.font.name = FONT_BODY
            run.font.size = Pt(9)
            run.font.bold = False
            run.font.color.rgb = TEXT_LIGHT_BODY

    # 4 Bottom KPI Metric Plinths
    kpis = [
        ("0", "Clash Invariants", "Zero educator, venue, or cohort overlaps", ACCENT_EMERALD),
        ("< 5.0s", "CP-SAT Solve Time", "Average solve time for full campus", ACCENT_BLUE),
        ("≥ 97.4%", "Disruption Retention", "Schedules preserved on faculty leave", ACCENT_PURPLE),
        ("100%", "Multi-Tenant Isolation", "Express AsyncLocalStorage scoping", ACCENT_CYAN)
    ]
    plinth_w = Inches(2.78)
    plinth_gap = Inches(0.2)
    for i, (val, lbl, sub, col) in enumerate(kpis):
        px = start_x + i * (plinth_w + plinth_gap)
        add_stat_plinth(slide, px, Inches(5.45), plinth_w, Inches(1.35), val, lbl, sub, accent_color=col)

def build_slide_3_problem_formulation(prs):
    """Slide 3: Problem Formulation & Computational Complexity"""
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    bg = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, prs.slide_height)
    set_shape_flat(bg, BG_LIGHT)
    
    add_header(slide, "02. Problem Formulation & Complexity",
               "The Collegiate Timetabling Crisis: Combinatorial Explosion",
               "University timetabling belongs to the NP-Hard computational complexity class, with search spaces exceeding 10^1350.")
    add_footer(slide, 3)

    # Left Card: Combinatorial Explosion Math
    left_w = Inches(5.7)
    create_card(slide, Inches(0.8), Inches(1.8), left_w, Inches(5.0))
    
    tb_l = slide.shapes.add_textbox(Inches(1.05), Inches(2.0), left_w - Inches(0.5), Inches(4.6))
    tf_l = tb_l.text_frame
    tf_l.word_wrap = True
    
    p = tf_l.paragraphs[0]
    p.text = "COMBINATORIAL SEARCH SPACE FORMULATION"
    p.font.name = FONT_HEADING
    p.font.size = Pt(9.5)
    p.font.bold = True
    p.font.color.rgb = ACCENT_BLUE
    
    p = tf_l.add_paragraph()
    p.text = "Asymptotic Growth Equation:"
    p.font.name = FONT_HEADING
    p.font.size = Pt(13)
    p.font.bold = True
    p.font.color.rgb = TEXT_LIGHT_TITLE
    p.space_before = Pt(4)
    
    # Formula Callout
    p_f = tf_l.add_paragraph()
    p_f.text = "Search Space = O( |V|^|S| × |T|^|S| ) ≈ 10^[ |S| · (log10|V| + log10|T|) ]"
    p_f.font.name = FONT_MONO
    p_f.font.size = Pt(10.5)
    p_f.font.bold = True
    p_f.font.color.rgb = ACCENT_PURPLE
    p_f.space_before = Pt(6)
    p_f.space_after = Pt(6)
    
    math_bullets = [
        ("|S| = Curricular Sessions", "Course instruction instances requiring assignment (e.g. 450 sessions in engineering)."),
        ("|V| = Campus Venues", "Available physical lecture halls, computer centers, and specialized laboratories (e.g. 25 venues)."),
        ("|T| = Discrete Timeslots", "Standardized academic periods across weekly calendar (e.g. 5 days × 8 slots = 40 timeslots)."),
        ("Resulting Decision States", "10^[450 × (1.40 + 1.60)] = 10^1350 possible combinations. For context, atoms in the observable universe ≈ 10^80."),
        ("Why Heuristics Fail", "Greedy algorithms and manual Excel attempts get trapped in local minima; satisfying session 420 often destroys sessions 12, 45, and 98.")
    ]
    for h, b in math_bullets:
        p_b = tf_l.add_paragraph()
        p_b.text = f"• {h}: "
        p_b.font.name = FONT_HEADING
        p_b.font.size = Pt(9.5)
        p_b.font.bold = True
        p_b.font.color.rgb = TEXT_LIGHT_TITLE
        p_b.space_before = Pt(4)
        run = p_b.add_run()
        run.text = b
        run.font.name = FONT_BODY
        run.font.size = Pt(9)
        run.font.color.rgb = TEXT_LIGHT_BODY

    # Right Card: 4 Failure Modes of Manual Workflows
    right_w = Inches(5.7)
    create_card(slide, Inches(6.833), Inches(1.8), right_w, Inches(5.0))
    
    tb_r = slide.shapes.add_textbox(Inches(7.08), Inches(2.0), right_w - Inches(0.5), Inches(4.6))
    tf_r = tb_r.text_frame
    tf_r.word_wrap = True
    
    p = tf_r.paragraphs[0]
    p.text = "CRITICAL FAILURES OF TRADITIONAL WORKFLOWS"
    p.font.name = FONT_HEADING
    p.font.size = Pt(9.5)
    p.font.bold = True
    p.font.color.rgb = RGBColor(220, 38, 38) # Crimson
    
    p = tf_r.add_paragraph()
    p.text = "Why Collegiate Spreadsheets Inevitably Collapse:"
    p.font.name = FONT_HEADING
    p.font.size = Pt(13)
    p.font.bold = True
    p.font.color.rgb = TEXT_LIGHT_TITLE
    p.space_before = Pt(4)
    
    failures = [
        ("Educator Double-Booking",
         "A professor is accidentally scheduled for 'Design & Analysis of Algorithms' in Hall 201 and 'Compiler Design' in Hall 304 during the identical Monday 10:00 AM period."),
        ("Venue Overload & Equipment Mismatch",
         "A 65-student section is allocated to a 40-seat seminar hall, or a DBMS practical requiring SQL Workbench is routed to a basic lecture classroom lacking computing terminals."),
        ("Laboratory Break Straddling",
         "A mandatory 3-hour Python laboratory is fragmented across the campus lunch break or split across morning and afternoon shifts, violating pedagogical continuity."),
        ("Catastrophic Faculty Absence Fragility",
         "When an educator takes unexpected medical leave, manual substitution attempts cause a cascade of secondary double-bookings across other classes.")
    ]
    for title, desc in failures:
        p_f = tf_r.add_paragraph()
        p_f.text = f"✕ {title}"
        p_f.font.name = FONT_HEADING
        p_f.font.size = Pt(10)
        p_f.font.bold = True
        p_f.font.color.rgb = RGBColor(185, 28, 28)
        p_f.space_before = Pt(6)
        
        p_d = tf_r.add_paragraph()
        p_d.text = desc
        p_d.font.name = FONT_BODY
        p_d.font.size = Pt(9)
        p_d.font.color.rgb = TEXT_LIGHT_BODY
        p_d.space_before = Pt(1)

def build_slide_4_project_objectives(prs):
    """Slide 4: Project Objectives & Five Engineering Pillars"""
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    bg = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, prs.slide_height)
    set_shape_flat(bg, BG_LIGHT)
    
    add_header(slide, "03. Project Objectives & Scope",
               "Five Core Engineering Pillars of the ChronosAI Architecture",
               "Transforming university scheduling into an autonomous, fault-tolerant, and user-centric operating system.")
    add_footer(slide, 4)

    # 5 Pillars arranged in Top Row (2 Cards) and Bottom Row (3 Cards)
    # Top Row: 2 wide cards
    top_w = Inches(5.7)
    top_h = Inches(2.35)
    
    # Pillar 1
    create_card(slide, Inches(0.8), Inches(1.8), top_w, top_h)
    tb = slide.shapes.add_textbox(Inches(1.0), Inches(1.95), top_w - Inches(0.4), top_h - Inches(0.3))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.text = "PILLAR 01: MATHEMATICAL ZERO-CLASH OPTIMIZATION"
    p.font.name = FONT_HEADING
    p.font.size = Pt(9)
    p.font.bold = True
    p.font.color.rgb = ACCENT_BLUE
    p_t = tf.add_paragraph()
    p_t.text = "Google OR-Tools CP-SAT Constraint Engine"
    p_t.font.name = FONT_HEADING
    p_t.font.size = Pt(12)
    p_t.font.bold = True
    p_t.font.color.rgb = TEXT_LIGHT_TITLE
    p_t.space_before = Pt(2)
    p_b = tf.add_paragraph()
    p_b.text = "Formulates academic scheduling as a finite-domain Boolean Satisfiability (SAT) problem. Guarantees 100% clash-free assignments across educators, venues, and student cohorts with Minimal Unsatisfiable Subsets (MUS) diagnostics for over-constrained rules."
    p_b.font.name = FONT_BODY
    p_b.font.size = Pt(9)
    p_b.font.color.rgb = TEXT_LIGHT_BODY
    p_b.space_before = Pt(3)

    # Pillar 2
    create_card(slide, Inches(6.833), Inches(1.8), top_w, top_h)
    tb = slide.shapes.add_textbox(Inches(7.033), Inches(1.95), top_w - Inches(0.4), top_h - Inches(0.3))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.text = "PILLAR 02: MULTI-TENANT ENTERPRISE ISOLATION"
    p.font.name = FONT_HEADING
    p.font.size = Pt(9)
    p.font.bold = True
    p.font.color.rgb = ACCENT_PURPLE
    p_t = tf.add_paragraph()
    p_t.text = "AsyncLocalStorage & Auto-Scoped Mongoose Models"
    p_t.font.name = FONT_HEADING
    p_t.font.size = Pt(12)
    p_t.font.bold = True
    p_t.font.color.rgb = TEXT_LIGHT_TITLE
    p_t.space_before = Pt(2)
    p_b = tf.add_paragraph()
    p_b.text = "Strict logical tenant boundaries for university departments. Automatic injection of institutionId discriminators across all database mutations and queries, backed by Argon2id password security, atomic JWT refresh rotation, and OWASP Top 10 defenses."
    p_b.font.name = FONT_BODY
    p_b.font.size = Pt(9)
    p_b.font.color.rgb = TEXT_LIGHT_BODY
    p_b.space_before = Pt(3)

    # Bottom Row: 3 cards
    bot_w = Inches(3.75)
    bot_h = Inches(2.45)
    bot_y = Inches(4.35)
    
    pillars_bot = [
        ("PILLAR 03", "Arbitrary Time Structures", ACCENT_CYAN,
         "Custom Duration Engine (15–180m)",
         "Supports non-standard periods (e.g. 50-minute lectures, 75-minute block periods), flexible daily slot counts (4–12), custom campus start times, and non-destructive schedule recalculation."),
        ("PILLAR 04", "Autonomous Disruption", ACCENT_EMERALD,
         "Self-Healing Emergency Recovery",
         "When faculty take sudden leave, the Disruption Engine simulates substitutions, checks qualified departmental peers, and applies minimal-perturbation graph search preserving ≥ 97.4% of sessions intact."),
        ("PILLAR 05", "Vector Wall Charts", ACCENT_AMBER,
         "Publication-Grade PDF Exporters",
         "One-click generation of A4 landscape vector PDF wall charts with official institutional letterheads and Dean signatories, alongside consolidated UTF-8 BOM CSV exports for University ERP / SIS systems.")
    ]

    for i, (pill_num, pill_title, col, pill_sub, pill_desc) in enumerate(pillars_bot):
        bx = Inches(0.8) + i * (bot_w + Inches(0.24))
        create_card(slide, bx, bot_y, bot_w, bot_h)
        
        tb = slide.shapes.add_textbox(bx + Inches(0.15), bot_y + Inches(0.15), bot_w - Inches(0.3), bot_h - Inches(0.3))
        tf = tb.text_frame
        tf.word_wrap = True
        
        p = tf.paragraphs[0]
        p.text = f"{pill_num}: {pill_title.upper()}"
        p.font.name = FONT_HEADING
        p.font.size = Pt(8.5)
        p.font.bold = True
        p.font.color.rgb = col
        
        p_t = tf.add_paragraph()
        p_t.text = pill_sub
        p_t.font.name = FONT_HEADING
        p_t.font.size = Pt(11)
        p_t.font.bold = True
        p_t.font.color.rgb = TEXT_LIGHT_TITLE
        p_t.space_before = Pt(2)
        
        p_d = tf.add_paragraph()
        p_d.text = pill_desc
        p_d.font.name = FONT_BODY
        p_d.font.size = Pt(8.5)
        p_d.font.color.rgb = TEXT_LIGHT_BODY
        p_d.space_before = Pt(3)

def build_slide_5_math_model(prs):
    """Slide 5: Mathematical Modeling & CP-SAT Formulation"""
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    bg = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, prs.slide_height)
    set_shape_flat(bg, BG_LIGHT)
    
    add_header(slide, "04. Mathematical Optimization Model",
               "Formal CP-SAT Invariant Equations & Boolean Decision Variables",
               "Translating collegiate administrative rules into mathematical theorems solved via Constraint Programming.")
    add_footer(slide, 5)

    # Top Card: Primary Decision Variable & Entity Sets
    create_card(slide, Inches(0.8), Inches(1.8), Inches(11.733), Inches(1.3))
    tb_top = slide.shapes.add_textbox(Inches(1.0), Inches(1.9), Inches(11.333), Inches(1.1))
    tf_top = tb_top.text_frame
    tf_top.word_wrap = True
    
    p = tf_top.paragraphs[0]
    p.text = "PRIMARY BOOLEAN DECISION VARIABLE DEFINITION"
    p.font.name = FONT_HEADING
    p.font.size = Pt(9)
    p.font.bold = True
    p.font.color.rgb = ACCENT_BLUE
    
    p_eq = tf_top.add_paragraph()
    p_eq.text = "X[s, v, t] ∈ {0, 1}    ∀ s ∈ S,  v ∈ V(s),  t ∈ T(s)"
    p_eq.font.name = FONT_MONO
    p_eq.font.size = Pt(12)
    p_eq.font.bold = True
    p_eq.font.color.rgb = ACCENT_PURPLE
    p_eq.space_before = Pt(2)
    
    p_desc = tf_top.add_paragraph()
    p_desc.text = "X[s, v, t] = 1 if and only if Curricular Session s begins at Timeslot t in physical Venue v. S: Sessions with duration d_s; E: Educators with qualified courses; V: Venues with capacity and type; T: Discrete timeslots mapped by Day × Slots per day."
    p_desc.font.name = FONT_BODY
    p_desc.font.size = Pt(9)
    p_desc.font.color.rgb = TEXT_LIGHT_BODY
    p_desc.space_before = Pt(2)

    # Bottom 4 Cards (2x2 Grid) of Invariant Equations
    grid_w = Inches(5.7)
    grid_h = Inches(1.7)
    coords = [
        (Inches(0.8), Inches(3.3)),
        (Inches(6.833), Inches(3.3)),
        (Inches(0.8), Inches(5.15)),
        (Inches(6.833), Inches(5.15))
    ]

    equations = [
        ("1. Exact Session Scheduling Invariant",
         "∑_(v ∈ V(s)) ∑_(t ∈ T(s)) X[s, v, t] = 1,   ∀ s ∈ S",
         "Every curricular session must be scheduled exactly once during the weekly timetable cycle. Over-scheduling or omitting sessions is strictly prohibited by solver bounds."),
        
        ("2. Venue Collision Exclusion Invariant",
         "∑_(s ∈ S(v)) ∑_(τ = max(0, t - d_s + 1))^t X[s, v, τ] ≤ 1,   ∀ v ∈ V, ∀ t ∈ T",
         "At any given timeslot t, no venue v can be occupied by more than one active session. Multi-slot sessions (duration d_s > 1) reserve the venue continuously without collision."),
        
        ("3. Educator Conflict Freedom Invariant",
         "∑_(s ∈ S(e)) ∑_(v ∈ V(s)) ∑_(τ = max(0, t - d_s + 1))^t X[s, v, τ] ≤ 1,   ∀ e ∈ E, ∀ t ∈ T",
         "No educator e can teach more than one session at the same timeslot across any campus venue. Eliminates professor double-booking with mathematical certainty."),
        
        ("4. Break Straddling & Day Boundary Invariant",
         "X[s, v, t] = 0   if (t mod K) + d_s > K  or  [t mod K, t mod K + d_s) ∩ B ≠ ∅",
         "Multi-slot laboratory sessions cannot cross day boundaries or lunch/recess intervals B. Practical labs are guaranteed uninterrupted continuous execution.")
    ]

    for (x, y), (title, eq, expl) in zip(coords, equations):
        create_card(slide, x, y, grid_w, grid_h)
        tb = slide.shapes.add_textbox(x + Inches(0.18), y + Inches(0.12), grid_w - Inches(0.36), grid_h - Inches(0.24))
        tf = tb.text_frame
        tf.word_wrap = True
        
        p = tf.paragraphs[0]
        p.text = title
        p.font.name = FONT_HEADING
        p.font.size = Pt(9.5)
        p.font.bold = True
        p.font.color.rgb = ACCENT_BLUE
        
        p_eq = tf.add_paragraph()
        p_eq.text = eq
        p_eq.font.name = FONT_MONO
        p_eq.font.size = Pt(9)
        p_eq.font.bold = True
        p_eq.font.color.rgb = TEXT_LIGHT_TITLE
        p_eq.space_before = Pt(2)
        
        p_ex = tf.add_paragraph()
        p_ex.text = expl
        p_ex.font.name = FONT_BODY
        p_ex.font.size = Pt(8.5)
        p_ex.font.color.rgb = TEXT_LIGHT_BODY
        p_ex.space_before = Pt(2)

def build_slide_6_system_architecture(prs):
    """Slide 6: System Architecture & Technology Topology"""
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    bg = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, prs.slide_height)
    set_shape_flat(bg, BG_LIGHT)
    
    add_header(slide, "05. Full-Stack System Architecture",
               "Tiered Monorepo Topology: Clean Separation of Concerns",
               "Enterprise full-stack pipeline separating client presentation, API orchestration, and heavy solver computation.")
    add_footer(slide, 6)

    # 4 Architectural Columns
    col_w = Inches(2.78)
    col_h = Inches(4.0)
    gap = Inches(0.2)
    start_x = Inches(0.8)
    top_y = Inches(1.8)

    tiers = [
        ("TIER 1: WEB SPA", "Client Presentation", ACCENT_BLUE,
         "apps/client",
         [("React 19 & Vite 6", "Sub-second HMR, tree-shaken ESM builds."),
          ("TypeScript 5.7", "End-to-end typed contracts across boundaries."),
          ("Tailwind CSS v4", "High-craft monotone design system."),
          ("Interactive Matrix Grid", "Cohort, faculty, and venue timetable views."),
          ("Real-Time Conflict Auditor", "Sub-5ms bitmask clash checks in HUD.")]),

        ("TIER 2: API GATEWAY", "Core Backend API", ACCENT_PURPLE,
         "apps/server",
         [("Node.js 22 LTS & Express 5", "Modern async request lifecycle."),
          ("AsyncLocalStorage Context", "Tenant isolation auto-injected in requests."),
          ("Argon2id & JWT Rotation", "Secure HTTP-only cookies with breach trips."),
          ("Atomic CSV Ingestion", "Row-level validation with auto rollback."),
          ("SolveRequestBuilder", "Compiles DB state into solver JSON payload.")]),

        ("TIER 3: MESSAGE BUS", "Distributed Queue", ACCENT_AMBER,
         "Redis 7.4 + BullMQ",
         [("BullMQ Job Queue", "Decouples heavy compute from HTTP requests."),
          ("WebSocket Telemetry", "Streams solver progress updates to client."),
          ("Distributed Rate-Limiting", "Protects solver endpoints from DoS."),
          ("Session Revocation Store", "Instant blacklisting on logout/breach."),
          ("Transient Job State", "Fail-safe retries and job status tracking.")]),

        ("TIER 4: SOLVER WORKER", "Optimization Service", ACCENT_EMERALD,
         "apps/solver",
         [("Python 3.12 & FastAPI", "High-performance microservice runtime."),
          ("Google OR-Tools CP-SAT", "Parallel SAT search with 8 worker threads."),
          ("MUS Conflict Diagnostics", "Explains over-constrained rules in <300ms."),
          ("Deterministic Seeding", "Guarantees reproducible timetable generation."),
          ("Disruption Graph Engine", "Calculates minimal-perturbation substitutions.")])
    ]

    for i, (tag, name, col, path, items) in enumerate(tiers):
        x = start_x + i * (col_w + gap)
        create_card(slide, x, top_y, col_w, col_h)
        
        tb = slide.shapes.add_textbox(x + Inches(0.14), top_y + Inches(0.15), col_w - Inches(0.28), col_h - Inches(0.3))
        tf = tb.text_frame
        tf.word_wrap = True
        
        p = tf.paragraphs[0]
        p.text = tag
        p.font.name = FONT_HEADING
        p.font.size = Pt(8)
        p.font.bold = True
        p.font.color.rgb = col
        
        p_n = tf.add_paragraph()
        p_n.text = name
        p_n.font.name = FONT_HEADING
        p_n.font.size = Pt(11)
        p_n.font.bold = True
        p_n.font.color.rgb = TEXT_LIGHT_TITLE
        p_n.space_before = Pt(2)
        
        p_p = tf.add_paragraph()
        p_p.text = path
        p_p.font.name = FONT_MONO
        p_p.font.size = Pt(8)
        p_p.font.color.rgb = TEXT_LIGHT_MUTED
        p_p.space_before = Pt(1)
        p_p.space_after = Pt(4)
        
        for item_t, item_d in items:
            p_it = tf.add_paragraph()
            p_it.text = f"• {item_t}"
            p_it.font.name = FONT_HEADING
            p_it.font.size = Pt(8.5)
            p_it.font.bold = True
            p_it.font.color.rgb = TEXT_LIGHT_TITLE
            p_it.space_before = Pt(3)
            
            p_id = tf.add_paragraph()
            p_id.text = f"  {item_d}"
            p_id.font.name = FONT_BODY
            p_id.font.size = Pt(8)
            p_id.font.color.rgb = TEXT_LIGHT_BODY

    # Database Bottom Banner
    db_card = create_card(slide, start_x, Inches(5.95), Inches(11.733), Inches(0.85))
    tb_db = slide.shapes.add_textbox(start_x + Inches(0.2), Inches(6.05), Inches(11.333), Inches(0.65))
    tf_db = tb_db.text_frame
    tf_db.word_wrap = True
    p_db = tf_db.paragraphs[0]
    p_db.text = "DATABASE & STORAGE LAYER: MongoDB 7.0 Multi-Tenant Cluster"
    p_db.font.name = FONT_HEADING
    p_db.font.size = Pt(9.5)
    p_db.font.bold = True
    p_db.font.color.rgb = ACCENT_BLUE
    p_db_desc = tf_db.add_paragraph()
    p_db_desc.text = "Houses normalized academic collections (Institutions, Users, Departments, Programs, Venues, Educators, Courses, Timetables, Disruptions). All collections feature mandatory tenant compound indexes: { institutionId: 1, code: 1 } guaranteeing zero cross-institution data bleed."
    p_db_desc.font.name = FONT_BODY
    p_db_desc.font.size = Pt(8.5)
    p_db_desc.font.color.rgb = TEXT_LIGHT_BODY
    p_db_desc.space_before = Pt(1)

def build_slide_7_deep_module_seams(prs):
    """Slide 7: Deep Module Seams & Codebase Engineering"""
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    bg = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, prs.slide_height)
    set_shape_flat(bg, BG_LIGHT)
    
    add_header(slide, "06. Software Engineering & Deep Seams",
               "Deep Module Design: Maximum Behavior Behind Minimal Interfaces",
               "Adhering to the Deep Module Principle: small, cohesive TypeScript interfaces hiding massive algorithmic depth.")
    add_footer(slide, 7)

    # 5 Seam Cards
    seams = [
        ("Seam 1", "TimetableSolverAdapter",
         "solve(req)  |  cancel(jobId)  |  getStatus(jobId)",
         "Hides FastAPI HTTP transports, Redis BullMQ coordination, CP-SAT SAT clause compilation, CDCL Boolean satisfiability pruning, and timeout circuit-breakers. Callers know nothing of Python or SAT mechanics."),
        
        ("Seam 2", "ConstraintCompiler",
         "compile(rawRules, ctx)  |  validateFeasibilityBounds(payload)",
         "Hides AST parsing, entity ID verification, bounds checking (e.g. preventing 10 hours scheduled in an 8-hour day), and mapping to SAT decision variables X[s,v,t]."),
        
        ("Seam 3", "ConflictAuditor",
         "auditMove(schedule, moveIntent) -> ConflictAuditReport",
         "Executes sub-5ms in-memory bitmask clash checks across all 3 dimensions (Educator, Venue, Cohort) for real-time drag-and-drop HUD rendering without hitting the database."),
        
        ("Seam 4", "DisruptionEngine",
         "resolveAbsence(disruptionNotice) -> Promise<SubstitutionPlan>",
         "Runs minimal-perturbation graph search across departmental faculty rosters, verifies zero secondary collisions, and generates student notification templates preserving ≥ 97.4% sessions."),
        
        ("Seam 5", "TimetableExporterAdapter",
         "exportBatch(req)  |  exportSingleCohort(id, format)",
         "Serializes multi-class schedules into paginated A4 landscape vector PDF wall charts with official letterheads and Dean signatories, plus Excel UTF-8 BOM CSV feeds.")
    ]

    card_w = Inches(11.733)
    card_h = Inches(0.9)
    gap = Inches(0.12)
    start_y = Inches(1.8)

    for i, (tag, iface_name, signature, depth) in enumerate(seams):
        y = start_y + i * (card_h + gap)
        create_card(slide, Inches(0.8), y, card_w, card_h)
        
        tb = slide.shapes.add_textbox(Inches(1.0), y + Inches(0.08), card_w - Inches(0.4), card_h - Inches(0.16))
        tf = tb.text_frame
        tf.word_wrap = True
        
        p = tf.paragraphs[0]
        p.text = f"{tag}: {iface_name}  "
        p.font.name = FONT_HEADING
        p.font.size = Pt(9.5)
        p.font.bold = True
        p.font.color.rgb = ACCENT_BLUE
        
        run_sig = p.add_run()
        run_sig.text = f"[{signature}]"
        run_sig.font.name = FONT_MONO
        run_sig.font.size = Pt(8.5)
        run_sig.font.color.rgb = ACCENT_PURPLE
        
        p_d = tf.add_paragraph()
        p_d.text = depth
        p_d.font.name = FONT_BODY
        p_d.font.size = Pt(8.5)
        p_d.font.color.rgb = TEXT_LIGHT_BODY
        p_d.space_before = Pt(2)

def build_slide_8_multi_tenancy_security(prs):
    """Slide 8: Core Feature 1 - Multi-Tenancy & Enterprise Security"""
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    bg = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, prs.slide_height)
    set_shape_flat(bg, BG_LIGHT)
    
    add_header(slide, "07. Core Feature 01 - Tenancy & Security",
               "Logical Tenant Isolation & Hardened Institutional Security",
               "Zero data bleed across collegiate institutions backed by cryptographic authentication and OWASP Top 10 compliance.")
    add_footer(slide, 8)

    half_w = Inches(5.7)
    card_h = Inches(5.0)

    # Left: Multi-Tenant Isolation
    create_card(slide, Inches(0.8), Inches(1.8), half_w, card_h)
    tb_l = slide.shapes.add_textbox(Inches(1.0), Inches(2.0), half_w - Inches(0.4), card_h - Inches(0.4))
    tf_l = tb_l.text_frame
    tf_l.word_wrap = True
    
    p = tf_l.paragraphs[0]
    p.text = "LOGICAL MULTI-TENANT ISOLATION ARCHITECTURE"
    p.font.name = FONT_HEADING
    p.font.size = Pt(9.5)
    p.font.bold = True
    p.font.color.rgb = ACCENT_BLUE
    
    tenancy_points = [
        ("AsyncLocalStorage Request Scope",
         "Node.js AsyncLocalStorage tracks active institutionId per async execution tree. Middleware extracts tenant from verified JWT and binds context across all service calls."),
        ("Automatic Mongoose Tenant Scoping Plugin",
         "Custom repository plugin intercepts find, findOne, update, and aggregate queries, automatically injecting { institutionId } discriminator. Prevents developer omission bugs."),
        ("Tenant-First Compound Indexing",
         "All collections indexed with compound keys { institutionId: 1, ... } guaranteeing fast query performance and hardware-level segregation in MongoDB."),
        ("BOLA / IDOR Penetration Testing",
         "Gated by 145 automated backend tests verifying that User A from College X cannot inspect, mutate, or export schedules from College Y, even with crafted entity IDs.")
    ]
    for title, desc in tenancy_points:
        p_t = tf_l.add_paragraph()
        p_t.text = f"✔ {title}"
        p_t.font.name = FONT_HEADING
        p_t.font.size = Pt(10)
        p_t.font.bold = True
        p_t.font.color.rgb = TEXT_LIGHT_TITLE
        p_t.space_before = Pt(6)
        
        p_d = tf_l.add_paragraph()
        p_d.text = desc
        p_d.font.name = FONT_BODY
        p_d.font.size = Pt(8.5)
        p_d.font.color.rgb = TEXT_LIGHT_BODY
        p_d.space_before = Pt(1)

    # Right: Cryptographic Security & Anti-RCE
    create_card(slide, Inches(6.833), Inches(1.8), half_w, card_h)
    tb_r = slide.shapes.add_textbox(Inches(7.033), Inches(2.0), half_w - Inches(0.4), card_h - Inches(0.4))
    tf_r = tb_r.text_frame
    tf_r.word_wrap = True
    
    p = tf_r.paragraphs[0]
    p.text = "CRYPTOGRAPHIC SECURITY & DEFENSE-IN-DEPTH"
    p.font.name = FONT_HEADING
    p.font.size = Pt(9.5)
    p.font.bold = True
    p.font.color.rgb = ACCENT_PURPLE
    
    sec_points = [
        ("Argon2id Password Hashing",
         "Pass-words hashed with Argon2id using per-user unique cryptographic salt. Immune to GPU/ASIC rainbow table attacks."),
        ("Atomic JWT Refresh Rotation",
         "Access tokens expire in 15 minutes. Refresh tokens undergo atomic rotation on use; reuse of an expired refresh token triggers instant tripwire revocation across all sessions."),
        ("Strict Anti-RCE Rule Compilation",
         "Custom HOD constraint rules are parsed via a deterministic AST compiler into typed JSON schemas. The codebase strictly prohibits eval(), Function(), or dynamic scripting."),
        ("Enterprise HTTP Hardening",
         "Helmet security headers, strict Content Security Policy (CSP), CORS white-listing, distributed Redis rate-limiting (preventing solve endpoint DoS), and audit logging.")
    ]
    for title, desc in sec_points:
        p_t = tf_r.add_paragraph()
        p_t.text = f"✔ {title}"
        p_t.font.name = FONT_HEADING
        p_t.font.size = Pt(10)
        p_t.font.bold = True
        p_t.font.color.rgb = TEXT_LIGHT_TITLE
        p_t.space_before = Pt(6)
        
        p_d = tf_r.add_paragraph()
        p_d.text = desc
        p_d.font.name = FONT_BODY
        p_d.font.size = Pt(8.5)
        p_d.font.color.rgb = TEXT_LIGHT_BODY
        p_d.space_before = Pt(1)

def build_slide_9_onboarding_csv(prs):
    """Slide 9: Core Feature 2 - 8-Step Onboarding & Relational CSV Pipeline"""
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    bg = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, prs.slide_height)
    set_shape_flat(bg, BG_LIGHT)
    
    add_header(slide, "08. Core Feature 02 - Setup & Ingestion",
               "Streamlined Data Pipeline: 8-Step Wizard & Atomic CSV Ingestion",
               "Transforming complex collegiate configuration into an error-resilient, guided progressive workflow.")
    add_footer(slide, 9)

    half_w = Inches(5.7)
    card_h = Inches(5.0)

    # Left: 8-Step Wizard Steps
    create_card(slide, Inches(0.8), Inches(1.8), half_w, card_h)
    tb_l = slide.shapes.add_textbox(Inches(1.0), Inches(2.0), half_w - Inches(0.4), card_h - Inches(0.4))
    tf_l = tb_l.text_frame
    tf_l.word_wrap = True
    
    p = tf_l.paragraphs[0]
    p.text = "THE 8-STEP PROGRESSIVE ONBOARDING WIZARD"
    p.font.name = FONT_HEADING
    p.font.size = Pt(9.5)
    p.font.bold = True
    p.font.color.rgb = ACCENT_BLUE
    
    steps = [
        ("Step 1: Academic Time Structure", "Days of operation, period duration, start times, break intervals."),
        ("Step 2: Department Setup", "Department codes, leadership, contact info (e.g. Dept of CSE)."),
        ("Step 3: Academic Programs & Cohorts", "B.Tech CSE, student sections, intake capacities, semester counts."),
        ("Step 4: Venues & Specialized Labs", "Lecture halls, programming labs, workshop capacities, smart equipment."),
        ("Step 5: Educators & Faculty Rosters", "Faculty profiles, department affiliations, daily/weekly workload caps."),
        ("Step 6: Curricular Course Offerings", "Subject codes, Lecture-Tutorial-Practical (L-T-P) credit quotas."),
        ("Step 7: HOD Dynamic Rules", "Contiguous 2-hour lab blocks, blackout days, elective basket groupings."),
        ("Step 8: Pre-Solve Feasibility & Review", "Mathematical supply-vs-demand meter validating feasibility before solve.")
    ]
    for s_title, s_desc in steps:
        p_s = tf_l.add_paragraph()
        p_s.text = f"{s_title}: "
        p_s.font.name = FONT_HEADING
        p_s.font.size = Pt(8.5)
        p_s.font.bold = True
        p_s.font.color.rgb = TEXT_LIGHT_TITLE
        p_s.space_before = Pt(3)
        run = p_s.add_run()
        run.text = s_desc
        run.font.name = FONT_BODY
        run.font.size = Pt(8)
        run.font.color.rgb = TEXT_LIGHT_BODY

    # Right: Atomic Relational CSV Ingestion Pipeline
    create_card(slide, Inches(6.833), Inches(1.8), half_w, card_h)
    tb_r = slide.shapes.add_textbox(Inches(7.033), Inches(2.0), half_w - Inches(0.4), card_h - Inches(0.4))
    tf_r = tb_r.text_frame
    tf_r.word_wrap = True
    
    p = tf_r.paragraphs[0]
    p.text = "ATOMIC RELATIONAL CSV INGESTION PIPELINE"
    p.font.name = FONT_HEADING
    p.font.size = Pt(9.5)
    p.font.bold = True
    p.font.color.rgb = ACCENT_EMERALD
    
    csv_points = [
        ("Debounced Idempotent Autosave",
         "Admins can configure Step 4, close the browser, and resume seamlessly on any machine. Wizard draft state is continuously preserved in database without corrupting active timetables."),
        ("Bulk Excel / CSV Ingestion",
         "Colleges can import hundreds of faculty records and course offerings simultaneously using standardized CSV templates."),
        ("Row-Level Relational Validation",
         "The CSV parser verifies foreign key integrity before touching the database. If line 482 references a non-existent room code, the parser flags the exact row and column."),
        ("Transactional Rollback (Zero Dirty Writes)",
         "If an error occurs midway through a 500-row file, the entire batch aborts with zero half-written records, guaranteeing database sanity.")
    ]
    for title, desc in csv_points:
        p_t = tf_r.add_paragraph()
        p_t.text = f"✔ {title}"
        p_t.font.name = FONT_HEADING
        p_t.font.size = Pt(10)
        p_t.font.bold = True
        p_t.font.color.rgb = TEXT_LIGHT_TITLE
        p_t.space_before = Pt(6)
        
        p_d = tf_r.add_paragraph()
        p_d.text = desc
        p_d.font.name = FONT_BODY
        p_d.font.size = Pt(8.5)
        p_d.font.color.rgb = TEXT_LIGHT_BODY
        p_d.space_before = Pt(1)

def build_slide_10_dynamic_time_structure(prs):
    """Slide 10: Core Feature 3 - Dynamic Academic Time Structure (With UI Screenshot)"""
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    bg = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, prs.slide_height)
    set_shape_flat(bg, BG_LIGHT)
    
    add_header(slide, "09. Core Feature 03 - Time Flexibility",
               "Arbitrary Period Durations & Non-Destructive Recalculation",
               "Supporting any collegiate calendar: from 50m lectures to 180m specialized laboratories with non-destructive timing shifts.")
    add_footer(slide, 10)

    # Left: UI Screenshot of Time Structure Modal
    left_w = Inches(4.5)
    create_card(slide, Inches(0.8), Inches(1.8), left_w, Inches(5.0))
    
    img_path = "docs/showcase/time_structure_modal.png"
    if os.path.exists(img_path):
        # Image is 635x903 (aspect ratio 0.70)
        slide.shapes.add_picture(img_path, Inches(1.15), Inches(1.95), Inches(3.8), Inches(4.2))
    
    caption_box = slide.shapes.add_textbox(Inches(0.9), Inches(6.25), left_w - Inches(0.2), Inches(0.45))
    tf_c = caption_box.text_frame
    tf_c.word_wrap = True
    p_c = tf_c.paragraphs[0]
    p_c.alignment = PP_ALIGN.CENTER
    p_c.text = "Figure 10.1: Interactive Schedule Timing Modal with live preview, preset buttons, and break interval selectors."
    p_c.font.name = FONT_BODY
    p_c.font.size = Pt(7.5)
    p_c.font.color.rgb = TEXT_LIGHT_MUTED

    # Right: Engineering Capabilities
    right_w = Inches(6.9)
    create_card(slide, Inches(5.633), Inches(1.8), right_w, Inches(5.0))
    tb_r = slide.shapes.add_textbox(Inches(5.85), Inches(2.0), right_w - Inches(0.4), Inches(4.6))
    tf_r = tb_r.text_frame
    tf_r.word_wrap = True
    
    p = tf_r.paragraphs[0]
    p.text = "ENGINEERING CAPABILITIES & TIMING ENGINE"
    p.font.name = FONT_HEADING
    p.font.size = Pt(9.5)
    p.font.bold = True
    p.font.color.rgb = ACCENT_BLUE
    
    timing_points = [
        ("Arbitrary Period Durations (15 to 180 Minutes)",
         "Legacy software assumes rigid 60-minute bells. ChronosAI accommodates any collegiate period: 45m, 50m, 55m, 75m block lectures, or 120m/180m practicals."),
        ("Configurable Campus Day Start & Operating Days",
         "Custom morning start times (e.g. 08:30 AM or 09:15 AM) and customizable operational days (Monday–Friday or Monday–Saturday) tailored to SISTec-R academic norms."),
        ("Non-Destructive Recalculation Engine",
         "When an administrator updates duration from 60m to 50m, the engine preserves discrete slot assignments while dynamically recomputing all start/end timestamps (09:00 -> 09:50, 09:50 -> 10:40) across all rendered views."),
        ("Multi-Break Non-Straddle Protection",
         "Guarantees that morning recesses, 1-hour lunch breaks, and prayer hours are non-negotiable temporal boundaries. Multi-hour sessions never straddle across recess."),
        ("Slot Truncation Warning Circuit",
         "If reducing daily period count from 8 to 7 would truncate existing scheduled classes, ChronosAI flags an explicit warning modal detailing affected courses.")
    ]
    for title, desc in timing_points:
        p_t = tf_r.add_paragraph()
        p_t.text = f"✔ {title}"
        p_t.font.name = FONT_HEADING
        p_t.font.size = Pt(10)
        p_t.font.bold = True
        p_t.font.color.rgb = TEXT_LIGHT_TITLE
        p_t.space_before = Pt(5)
        
        p_d = tf_r.add_paragraph()
        p_d.text = desc
        p_d.font.name = FONT_BODY
        p_d.font.size = Pt(8.5)
        p_d.font.color.rgb = TEXT_LIGHT_BODY
        p_d.space_before = Pt(1)

def build_slide_11_disruption_engine(prs):
    """Slide 11: Core Feature 4 - Autonomous Disruption Recovery Engine"""
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    bg = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, prs.slide_height)
    set_shape_flat(bg, BG_LIGHT)
    
    add_header(slide, "10. Core Feature 04 - Autonomous Disruption",
               "Self-Healing Schedules: Autonomous Faculty Disruption Recovery",
               "Resolving unexpected faculty medical leave and venue closures while preserving ≥ 97.4% of the existing timetable.")
    add_footer(slide, 11)

    # 3 Horizontal Process Cards
    card_w = Inches(3.75)
    gap = Inches(0.24)
    start_x = Inches(0.8)
    top_y = Inches(1.8)
    card_h = Inches(3.2)

    steps = [
        ("STEP 01: DISRUPTION TRIGGER", "Incident Notice Injection", ACCENT_AMBER,
         [("Faculty Leave Record", "Administrator or HOD logs unexpected faculty absence or venue maintenance in HUD."),
          ("Session Flagging", "Impacted sessions are tagged as DISRUPTED in real time."),
          ("Campus Alert", "Status propagated to coordinators while keeping unaffected lectures running.")]),
        
        ("STEP 02: GRAPH SEARCH", "Substitute Peer Matching", ACCENT_BLUE,
         [("Department Peer Filtering", "Scans faculty roster for qualified educators matching the exact course curriculum."),
          ("Availability Check", "Verifies substitute faculty is completely free during the target timeslots."),
          ("Workload Limit Guard", "Ensures substitution does not breach the educator's daily or weekly workload caps.")]),
        
        ("STEP 03: MINIMAL PERTURBATION", "Self-Healing Solution", ACCENT_EMERALD,
         [("≥ 97.4% Schedule Retention", "Preserves unaffected sessions completely unchanged; zero unnecessary class reshuffling."),
          ("Delta Review Modal", "Presents HOD with a side-by-side proposal of original vs. proposed substitute."),
          ("One-Click Commit", "Instantly updates master database, student portals, and digital notice boards.")])
    ]

    for i, (tag, title, col, bullets) in enumerate(steps):
        x = start_x + i * (card_w + gap)
        create_card(slide, x, top_y, card_w, card_h)
        
        tb = slide.shapes.add_textbox(x + Inches(0.18), top_y + Inches(0.18), card_w - Inches(0.36), card_h - Inches(0.36))
        tf = tb.text_frame
        tf.word_wrap = True
        
        p = tf.paragraphs[0]
        p.text = tag
        p.font.name = FONT_HEADING
        p.font.size = Pt(8.5)
        p.font.bold = True
        p.font.color.rgb = col
        
        p_t = tf.add_paragraph()
        p_t.text = title
        p_t.font.name = FONT_HEADING
        p_t.font.size = Pt(12)
        p_t.font.bold = True
        p_t.font.color.rgb = TEXT_LIGHT_TITLE
        p_t.space_before = Pt(2)
        p_t.space_after = Pt(4)
        
        for b_t, b_d in bullets:
            p_b = tf.add_paragraph()
            p_b.text = f"• {b_t}: "
            p_b.font.name = FONT_HEADING
            p_b.font.size = Pt(8.5)
            p_b.font.bold = True
            p_b.font.color.rgb = TEXT_LIGHT_TITLE
            p_b.space_before = Pt(3)
            run = p_b.add_run()
            run.text = b_d
            run.font.name = FONT_BODY
            run.font.size = Pt(8)
            run.font.color.rgb = TEXT_LIGHT_BODY

    # Bottom Callout Card: Minimal Perturbation Guarantee
    bot_card = create_card(slide, start_x, Inches(5.2), Inches(11.733), Inches(1.6))
    tb_b = slide.shapes.add_textbox(start_x + Inches(0.2), Inches(5.3), Inches(11.333), Inches(1.4))
    tf_b = tb_b.text_frame
    tf_b.word_wrap = True
    
    p = tf_b.paragraphs[0]
    p.text = "THE MATHEMATICAL MINIMAL-PERTURBATION INVARIANT"
    p.font.name = FONT_HEADING
    p.font.size = Pt(9.5)
    p.font.bold = True
    p.font.color.rgb = ACCENT_PURPLE
    
    p_desc = tf_b.add_paragraph()
    p_desc.text = "Conventional academic software performs a full re-solve upon faculty leave, causing complete schedule churn across all students and teachers. ChronosAI optimizes a dual-objective cost function: (1) Resolve the disrupted session with high teacher qualification match, while (2) penalizing any deviation from the published schedule. Result: Over 97% of the campus timetable remains untouched, preventing student confusion and faculty frustration."
    p_desc.font.name = FONT_BODY
    p_desc.font.size = Pt(9)
    p_desc.font.color.rgb = TEXT_LIGHT_BODY
    p_desc.space_before = Pt(2)

def build_slide_12_matrix_grid_hud(prs):
    """Slide 12: Core Feature 5 - Matrix Grid Mission Control & Conflict Auditor (With UI Screenshot)"""
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    bg = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, prs.slide_height)
    set_shape_flat(bg, BG_LIGHT)
    
    add_header(slide, "11. Core Feature 05 - Mission Control",
               "Multi-Perspective Matrix Grid & Sub-5ms Real-Time Conflict Auditor",
               "Interactive high-density administrative workspace with instant visual clash detection and multi-perspective views.")
    add_footer(slide, 12)

    # Left: UI Screenshot of Workspace Cohort View
    left_w = Inches(6.2)
    create_card(slide, Inches(0.8), Inches(1.8), left_w, Inches(5.0))
    
    img_path = "docs/showcase/workspace_cohort_view.png"
    if os.path.exists(img_path):
        # Image is 1440x900 (16:10 aspect ratio)
        slide.shapes.add_picture(img_path, Inches(0.95), Inches(1.95), Inches(5.9), Inches(3.68))
    
    caption_box = slide.shapes.add_textbox(Inches(0.95), Inches(5.75), left_w - Inches(0.3), Inches(0.95))
    tf_c = caption_box.text_frame
    tf_c.word_wrap = True
    p_c = tf_c.paragraphs[0]
    p_c.text = "Figure 12.1: Workspace Cohort Matrix View showcasing 100% collision-free schedule, perspective toggles (Cohort / Educator / Venue), and real-time telemetry."
    p_c.font.name = FONT_BODY
    p_c.font.size = Pt(8)
    p_c.font.color.rgb = TEXT_LIGHT_MUTED

    # Right: Capabilities of Matrix Grid & Auditor
    right_w = Inches(5.2)
    create_card(slide, Inches(7.333), Inches(1.8), right_w, Inches(5.0))
    tb_r = slide.shapes.add_textbox(Inches(7.55), Inches(2.0), right_w - Inches(0.4), Inches(4.6))
    tf_r = tb_r.text_frame
    tf_r.word_wrap = True
    
    p = tf_r.paragraphs[0]
    p.text = "INTERACTIVE WORKSPACE CAPABILITIES"
    p.font.name = FONT_HEADING
    p.font.size = Pt(9.5)
    p.font.bold = True
    p.font.color.rgb = ACCENT_BLUE
    
    hud_points = [
        ("3 Core Navigational Perspectives",
         "1. Student Cohort View: Section-by-section schedule (e.g. B.Tech CSE Year 3 Section A).\n2. Educator View: Individual faculty teaching loads and office hours.\n3. Venue View: Room occupancy, equipment utilization, and empty slot discovery."),
        ("Sub-5ms Real-Time Conflict Auditor",
         "Runs in-memory bitmask audits. When an administrator manually drags a session or adjusts duration with the stepper, the auditor validates all 3 dimensions in < 5ms before database commit."),
        ("Session Duration Stepper",
         "Quickly extend 1-hour lectures into 2-hour lab blocks with one click. Spanned timeslots are checked instantly for double-booking."),
        ("Live Telemetry Gauges",
         "Displays instant statistics: Total Sessions Scheduled, Conflict Count (0), Solver Optimality Gap, and Resource Utilization Rate.")
    ]
    for title, desc in hud_points:
        p_t = tf_r.add_paragraph()
        p_t.text = f"✔ {title}"
        p_t.font.name = FONT_HEADING
        p_t.font.size = Pt(9.5)
        p_t.font.bold = True
        p_t.font.color.rgb = TEXT_LIGHT_TITLE
        p_t.space_before = Pt(5)
        
        p_d = tf_r.add_paragraph()
        p_d.text = desc
        p_d.font.name = FONT_BODY
        p_d.font.size = Pt(8)
        p_d.font.color.rgb = TEXT_LIGHT_BODY
        p_d.space_before = Pt(1)

def build_slide_13_publication_exports(prs):
    """Slide 13: Core Feature 6 - Publication-Grade Vector Wall Charts & ERP Exports"""
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    bg = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, prs.slide_height)
    set_shape_flat(bg, BG_LIGHT)
    
    add_header(slide, "12. Core Feature 06 - Official Artifacts",
               "Publication-Grade A4 Vector PDF Wall Charts & ERP Feeds",
               "Bridging algorithmic scheduling with collegiate physical notice boards and institutional accreditation standards.")
    add_footer(slide, 13)

    # Left: UI Screenshot of Export Modal
    left_w = Inches(5.8)
    create_card(slide, Inches(0.8), Inches(1.8), left_w, Inches(5.0))
    
    img_path = "docs/showcase/workspace_export_modal.png"
    if os.path.exists(img_path):
        slide.shapes.add_picture(img_path, Inches(0.95), Inches(1.95), Inches(5.5), Inches(3.43))
    
    caption_box = slide.shapes.add_textbox(Inches(0.95), Inches(5.6), left_w - Inches(0.3), Inches(1.0))
    tf_c = caption_box.text_frame
    tf_c.word_wrap = True
    p_c = tf_c.paragraphs[0]
    p_c.text = "Figure 13.1: Export Center showcasing batch vector PDF wall chart generation, cohort filtering, and Excel UTF-8 BOM CSV exporter."
    p_c.font.name = FONT_BODY
    p_c.font.size = Pt(8)
    p_c.font.color.rgb = TEXT_LIGHT_MUTED

    # Right: Export Specifications & Standards
    right_w = Inches(5.6)
    create_card(slide, Inches(6.933), Inches(1.8), right_w, Inches(5.0))
    tb_r = slide.shapes.add_textbox(Inches(7.15), Inches(2.0), right_w - Inches(0.4), Inches(4.6))
    tf_r = tb_r.text_frame
    tf_r.word_wrap = True
    
    p = tf_r.paragraphs[0]
    p.text = "EXPORT ARTIFACT SPECIFICATIONS"
    p.font.name = FONT_HEADING
    p.font.size = Pt(9.5)
    p.font.bold = True
    p.font.color.rgb = ACCENT_BLUE
    
    export_points = [
        ("A4 Landscape Vector PDF Wall Charts",
         "Publication-ready print layout tailored for physical collegiate notice boards. Renders crisp vector lines and text at any print resolution without raster blur."),
        ("Official Institutional Branding & Seals",
         "Automatically styled with Sagar Institute of Science, Technology and Research (SISTec-R) letterhead headers and departmental identification."),
        ("Accreditation & Dean Signatory Blocks",
         "Includes formal signature zones for Class Coordinator, Head of Department (HOD), and Dean of Academics for NAAC/NBA compliance."),
        ("Consolidated Excel UTF-8 BOM CSV Feeds",
         "Exports CSV files with UTF-8 Byte Order Mark (BOM). Opens cleanly in Microsoft Excel without character encoding corruption, ready for university ERP syndication."),
        ("Machine-Readable JSON Feeds",
         "REST API endpoints deliver structured JSON schemas for student mobile apps and digital campus kiosk integration.")
    ]
    for title, desc in export_points:
        p_t = tf_r.add_paragraph()
        p_t.text = f"✔ {title}"
        p_t.font.name = FONT_HEADING
        p_t.font.size = Pt(9.5)
        p_t.font.bold = True
        p_t.font.color.rgb = TEXT_LIGHT_TITLE
        p_t.space_before = Pt(4)
        
        p_d = tf_r.add_paragraph()
        p_d.text = desc
        p_d.font.name = FONT_BODY
        p_d.font.size = Pt(8)
        p_d.font.color.rgb = TEXT_LIGHT_BODY
        p_d.space_before = Pt(1)

def build_slide_14_benchmarks(prs):
    """Slide 14: Empirical Benchmarks & Automated Test Verification"""
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    bg = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, prs.slide_height)
    set_shape_flat(bg, BG_LIGHT)
    
    add_header(slide, "13. Empirical Benchmarks & Verification",
               "Empirical Solver Benchmarks & Automated Test Verification",
               "Demonstrating sub-5 second solve times and 100% test pass rate across realistic campus dimensions.")
    add_footer(slide, 14)

    # Benchmark Table Card (Native PowerPoint Table)
    create_card(slide, Inches(0.8), Inches(1.8), Inches(11.733), Inches(3.2))
    
    tb_title = slide.shapes.add_textbox(Inches(1.0), Inches(1.9), Inches(11.333), Inches(0.35))
    tf_tt = tb_title.text_frame
    p = tf_tt.paragraphs[0]
    p.text = "SOLVER SCALABILITY BENCHMARKS (TESTED ON 8-CORE CPU WORKSTATION)"
    p.font.name = FONT_HEADING
    p.font.size = Pt(9.5)
    p.font.bold = True
    p.font.color.rgb = ACCENT_BLUE

    # Native Table
    rows = [
        ["Scale Profile", "Sessions (|S|)", "Faculty (|E|)", "Venues (|V|)", "Decision Vars", "CP-SAT Solve Time", "Optimality Gap", "Peak RAM"],
        ["Small (Dept)", "50", "12", "8", "16,000", "0.24 seconds", "0.0% (Optimal)", "28 MB"],
        ["Medium (College)", "200", "35", "18", "144,000", "1.18 seconds", "0.0% (Optimal)", "46 MB"],
        ["Large (Campus)", "450", "70", "28", "504,000", "4.62 seconds", "0.0% (Optimal)", "72 MB"],
        ["Saturated (Uni)", "800+", "120", "45", "1,440,000", "12.40 seconds", "0.0% (Optimal)", "118 MB"]
    ]
    
    table_shape = slide.shapes.add_table(5, 8, Inches(1.0), Inches(2.3), Inches(11.333), Inches(2.4))
    table = table_shape.table
    col_widths = [Inches(1.8), Inches(1.3), Inches(1.2), Inches(1.2), Inches(1.4), Inches(1.8), Inches(1.5), Inches(1.133)]
    for i, w in enumerate(col_widths):
        table.columns[i].width = w

    for r_idx, row_data in enumerate(rows):
        for c_idx, cell_value in enumerate(row_data):
            cell = table.cell(r_idx, c_idx)
            is_hdr = (r_idx == 0)
            is_solve_time = (c_idx == 5 and not is_hdr)
            txt_col = ACCENT_BLUE if is_solve_time else None
            align = PP_ALIGN.LEFT if c_idx == 0 else PP_ALIGN.CENTER
            style_table_cell(cell, cell_value, is_header=is_hdr, is_dark=False, text_color=txt_col, bold=is_solve_time, font_size=8.5, align=align)

    # Bottom 3 Test Suite Plinths
    test_boxes = [
        ("145 / 145 PASSING", "Server Test Suite", "Tenancy isolation, IDOR defenses, Argon2id auth, CSV ingest, solver queue, PDF generator."),
        ("114 / 114 PASSING", "Client Test Suite", "Route guards, 8-step wizard, timing modal, matrix grid, conflict auditor, WCAG AA accessibility."),
        ("200+ PASSING", "Invariant Fuzz Runs", "Randomized seed stress tests confirming zero educator, venue, or cohort collisions across scale.")
    ]
    card_w = Inches(3.75)
    gap = Inches(0.24)
    for i, (stat, title, desc) in enumerate(test_boxes):
        x = Inches(0.8) + i * (card_w + gap)
        create_card(slide, x, Inches(5.2), card_w, Inches(1.6))
        tb = slide.shapes.add_textbox(x + Inches(0.15), Inches(5.3), card_w - Inches(0.3), Inches(1.4))
        tf = tb.text_frame
        tf.word_wrap = True
        
        p = tf.paragraphs[0]
        p.text = stat
        p.font.name = FONT_MONO
        p.font.size = Pt(13)
        p.font.bold = True
        p.font.color.rgb = ACCENT_EMERALD
        
        p_t = tf.add_paragraph()
        p_t.text = title
        p_t.font.name = FONT_HEADING
        p_t.font.size = Pt(10)
        p_t.font.bold = True
        p_t.font.color.rgb = TEXT_LIGHT_TITLE
        p_t.space_before = Pt(2)
        
        p_d = tf.add_paragraph()
        p_d.text = desc
        p_d.font.name = FONT_BODY
        p_d.font.size = Pt(8)
        p_d.font.color.rgb = TEXT_LIGHT_BODY
        p_d.space_before = Pt(2)

def build_slide_15_comparative_analysis(prs):
    """Slide 15: Comparative Analysis Matrix (ChronosAI vs Industry Alternatives)"""
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    bg = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, prs.slide_height)
    set_shape_flat(bg, BG_LIGHT)
    
    add_header(slide, "14. Competitive Evaluation",
               "ChronosAI vs. Conventional Timetabling Solutions",
               "Clear quantitative and operational superiority across all institutional dimensions.")
    add_footer(slide, 15)

    create_card(slide, Inches(0.8), Inches(1.8), Inches(11.733), Inches(5.0))

    matrix_rows = [
        ["Functional Dimension", "Manual Spreadsheets (Excel)", "Legacy Timetable Tools", "ChronosAI Academic Operating System"],
        ["Optimization Engine", "None (Manual trial & error)", "Heuristic / Genetic Algorithm", "Google OR-Tools CP-SAT (Exact Boolean SAT / ILP)"],
        ["Solve Duration", "2 to 3 Weeks of manual effort", "15 to 45 Minutes (Often sub-optimal)", "< 5.0 Seconds (< 0.0% Optimality Gap)"],
        ["Disruption Recovery", "Manual chaos & fresh clashes", "Full re-solve (Destroys whole schedule)", "Autonomous Substitution (≥ 97.4% Retained)"],
        ["Period Timing Flexibility", "Rigid static grid only", "Rigid 60-minute periods", "Dynamic 15–180m Arbitrary Periods & Break Guards"],
        ["Data Ingestion & Integrity", "Zero foreign key validation", "Basic manual web forms", "Atomic 8-Step Wizard + Row-Level CSV Rollback"],
        ["Official Output Artifacts", "Manual copy-paste formatting", "Basic unformatted HTML tables", "Publication A4 Landscape Vector PDFs & Excel BOM CSV"]
    ]

    table_shape = slide.shapes.add_table(7, 4, Inches(1.0), Inches(2.0), Inches(11.333), Inches(4.5))
    table = table_shape.table
    col_widths = [Inches(2.5), Inches(2.7), Inches(2.7), Inches(3.433)]
    for i, w in enumerate(col_widths):
        table.columns[i].width = w

    for r_idx, row_data in enumerate(matrix_rows):
        for c_idx, cell_value in enumerate(row_data):
            cell = table.cell(r_idx, c_idx)
            is_hdr = (r_idx == 0)
            is_chronos = (c_idx == 3 and not is_hdr)
            txt_col = ACCENT_BLUE if is_chronos else None
            align = PP_ALIGN.LEFT
            style_table_cell(cell, cell_value, is_header=is_hdr, is_dark=False, text_color=txt_col, bold=is_chronos, font_size=8.5, align=align)

def build_slide_16_conclusion_qa(prs):
    """Slide 16: Professional Dark Conclusion, Future Roadmap & Defense Q&A"""
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    bg = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, prs.slide_height)
    set_shape_flat(bg, BG_DARK)

    # Top Institutional Header
    inst_card = create_card(slide, Inches(0.8), Inches(0.55), Inches(11.733), Inches(0.85), is_dark=True, bg_color=CARD_DARK)
    tb_inst = slide.shapes.add_textbox(Inches(1.0), Inches(0.62), Inches(11.333), Inches(0.7))
    tf_inst = tb_inst.text_frame
    tf_inst.word_wrap = True
    
    p1 = tf_inst.paragraphs[0]
    p1.alignment = PP_ALIGN.CENTER
    p1.text = "SAGAR INSTITUTE OF SCIENCE, TECHNOLOGY AND RESEARCH (SISTEC-R), BHOPAL"
    p1.font.name = FONT_HEADING
    p1.font.size = Pt(13)
    p1.font.bold = True
    p1.font.color.rgb = RGBColor(255, 255, 255)
    
    p2 = tf_inst.add_paragraph()
    p2.alignment = PP_ALIGN.CENTER
    p2.text = "DEPARTMENT OF COMPUTER SCIENCE & ENGINEERING  •  MINOR PROJECT DEFENSE CLOSURE"
    p2.font.name = FONT_HEADING
    p2.font.size = Pt(9.5)
    p2.font.bold = True
    p2.font.color.rgb = ACCENT_CYAN
    p2.space_before = Pt(2)

    # Two Main Cards: Achievements vs. Future Roadmap
    half_w = Inches(5.7)
    card_h = Inches(3.6)
    top_y = Inches(1.6)

    # Left: Project Achievements
    create_card(slide, Inches(0.8), top_y, half_w, card_h, is_dark=True)
    tb_l = slide.shapes.add_textbox(Inches(1.0), top_y + Inches(0.18), half_w - Inches(0.4), card_h - Inches(0.36))
    tf_l = tb_l.text_frame
    tf_l.word_wrap = True
    
    p = tf_l.paragraphs[0]
    p.text = "PROJECT ACHIEVEMENTS & CONTRIBUTIONS"
    p.font.name = FONT_HEADING
    p.font.size = Pt(9.5)
    p.font.bold = True
    p.font.color.rgb = ACCENT_CYAN
    
    achievements = [
        ("Mathematical Proof of Zero Clashes", "Eliminated timetable conflict using Google OR-Tools CP-SAT, proving that university course scheduling can be fully automated."),
        ("Multi-Tenant Collegiate SaaS", "Engineered logical tenant segregation via AsyncLocalStorage and Mongoose scoping, ready for university-wide rollout."),
        ("Autonomous Disruption Self-Healing", "Pioneered a minimal-perturbation engine resolving faculty medical leave while preserving ≥ 97.4% of classes intact."),
        ("Publication-Ready Vector PDF Wall Charts", "Automated A4 landscape print wall charts with official Dean signatory lines and Excel CSV BOM feeds.")
    ]
    for h, b in achievements:
        p_t = tf_l.add_paragraph()
        p_t.text = f"✔ {h}"
        p_t.font.name = FONT_HEADING
        p_t.font.size = Pt(10)
        p_t.font.bold = True
        p_t.font.color.rgb = TEXT_DARK_TITLE
        p_t.space_before = Pt(5)
        
        p_d = tf_l.add_paragraph()
        p_d.text = b
        p_d.font.name = FONT_BODY
        p_d.font.size = Pt(8.5)
        p_d.font.color.rgb = TEXT_DARK_BODY
        p_d.space_before = Pt(1)

    # Right: Future Scope & Roadmap
    create_card(slide, Inches(6.833), top_y, half_w, card_h, is_dark=True)
    tb_r = slide.shapes.add_textbox(Inches(7.033), top_y + Inches(0.18), half_w - Inches(0.4), card_h - Inches(0.36))
    tf_r = tb_r.text_frame
    tf_r.word_wrap = True
    
    p = tf_r.paragraphs[0]
    p.text = "FUTURE RESEARCH & EXTENSION ROADMAP"
    p.font.name = FONT_HEADING
    p.font.size = Pt(9.5)
    p.font.bold = True
    p.font.color.rgb = ACCENT_AMBER
    
    roadmap = [
        ("IoT Smart Campus RFID & BLE Beacons", "Integrate door sensors and Bluetooth beacons for automated room occupancy verification and physical attendance tracking."),
        ("Student Elective Preference Bidding", "Implement Gale-Shapley stable-marriage matching algorithm to balance student elective preferences with venue capacity limits."),
        ("Offline-First Mobile PWA for Faculty", "Progressive Web App with background push notifications alerting educators to room relocations or substitution requests."),
        ("Multi-Campus Federated Scheduling", "Extend constraint graph across geographically separated satellite campuses with travel time buffer constraints.")
    ]
    for h, b in roadmap:
        p_t = tf_r.add_paragraph()
        p_t.text = f"➜ {h}"
        p_t.font.name = FONT_HEADING
        p_t.font.size = Pt(10)
        p_t.font.bold = True
        p_t.font.color.rgb = TEXT_DARK_TITLE
        p_t.space_before = Pt(5)
        
        p_d = tf_r.add_paragraph()
        p_d.text = b
        p_d.font.name = FONT_BODY
        p_d.font.size = Pt(8.5)
        p_d.font.color.rgb = TEXT_DARK_BODY
        p_d.space_before = Pt(1)

    # Bottom Callout & Team Signature Card
    bot_card = create_card(slide, Inches(0.8), Inches(5.35), Inches(11.733), Inches(1.6), is_dark=True, bg_color=CARD_DARK)
    tb_bot = slide.shapes.add_textbox(Inches(1.0), Inches(5.45), Inches(11.333), Inches(1.4))
    tf_bot = tb_bot.text_frame
    tf_bot.word_wrap = True
    
    p_thx = tf_bot.paragraphs[0]
    p_thx.alignment = PP_ALIGN.CENTER
    p_thx.text = "THANK YOU  •  OPEN FOR COMMITTEE DEFENSE & QUESTIONS"
    p_thx.font.name = FONT_HEADING
    p_thx.font.size = Pt(13)
    p_thx.font.bold = True
    p_thx.font.color.rgb = ACCENT_CYAN
    
    p_team = tf_bot.add_paragraph()
    p_team.alignment = PP_ALIGN.CENTER
    p_team.text = "Project Team:  1. Syed Adnan Hussaini   |   2. Ayush Soni   |   3. Raj Soni   |   4. Bhoomi Arya"
    p_team.font.name = FONT_HEADING
    p_team.font.size = Pt(10.5)
    p_team.font.bold = True
    p_team.font.color.rgb = TEXT_DARK_TITLE
    p_team.space_before = Pt(3)
    
    p_inst = tf_bot.add_paragraph()
    p_inst.alignment = PP_ALIGN.CENTER
    p_inst.text = "Department of Computer Science & Engineering  •  Sagar Institute of Science, Technology and Research (SISTec-R), Ratibad, Bhopal"
    p_inst.font.name = FONT_BODY
    p_inst.font.size = Pt(8.5)
    p_inst.font.color.rgb = TEXT_DARK_MUTED
    p_inst.space_before = Pt(2)


# ---------------------------------------------------------------------------
# MAIN EXECUTION ROUTINE
# ---------------------------------------------------------------------------
def main():
    print("[1/3] Initializing 16:9 Widescreen Presentation...")
    prs = pptx.Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)

    print("[2/3] Building 16 Production Slides...")
    build_slide_1_title(prs)
    build_slide_2_exec_summary(prs)
    build_slide_3_problem_formulation(prs)
    build_slide_4_project_objectives(prs)
    build_slide_5_math_model(prs)
    build_slide_6_system_architecture(prs)
    build_slide_7_deep_module_seams(prs)
    build_slide_8_multi_tenancy_security(prs)
    build_slide_9_onboarding_csv(prs)
    build_slide_10_dynamic_time_structure(prs)
    build_slide_11_disruption_engine(prs)
    build_slide_12_matrix_grid_hud(prs)
    build_slide_13_publication_exports(prs)
    build_slide_14_benchmarks(prs)
    build_slide_15_comparative_analysis(prs)
    build_slide_16_conclusion_qa(prs)

    output_path = "ChronosAI_College_Presentation.pptx"
    print(f"[3/3] Saving presentation to '{output_path}'...")
    prs.save(output_path)
    print(f"SUCCESS: Generated {len(prs.slides)} slides in '{output_path}'.")

if __name__ == "__main__":
    main()
