import { Link } from "react-router-dom";
import { Volume2Icon, Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export interface Hero01Props {
  onExploreDemo?: () => void;
  isDemoLoading?: boolean;
}

export function Hero01({ onExploreDemo, isDemoLoading }: Hero01Props = {}) {
  const handlePronounce = () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance("A square");
      utterance.rate = 0.9;
      window.speechSynthesis.speak(utterance);
    }
  };

  return (
    <div className="relative w-full overflow-hidden py-6 sm:py-8">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="screen-line-top screen-line-bottom relative border-x border-line overflow-hidden">
          {/* Mobile Golden Spiral Blueprint Wireframe */}
          <svg
            className="pointer-events-none absolute inset-0 overflow-visible text-line md:hidden"
            viewBox="0 0 210 340"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <g className="text-line">
              <path
                d="M380.853 105.099L-201.625 464.632"
                stroke="currentColor"
                strokeDasharray="4 2"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d="M-165.247 -267.831L369.777 600.141"
                stroke="currentColor"
                strokeDasharray="4 2"
                vectorEffect="non-scaling-stroke"
              />
            </g>

            <g>
              <path
                d="M209.5 260L130 260"
                stroke="currentColor"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d="M129.5 339.5L129.5 210"
                stroke="currentColor"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d="M159.5 260L159.5 210"
                stroke="currentColor"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d="M3.09944e-06 210L209.5 210"
                stroke="currentColor"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d="M160 240L130.133 240"
                stroke="currentColor"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d="M149.5 240L149.5 260"
                stroke="currentColor"
                vectorEffect="non-scaling-stroke"
              />
            </g>

            <g>
              <rect
                x="159.5"
                y="210"
                width="30"
                height="30"
                transform="rotate(90 159.5 210)"
                stroke="currentColor"
                vectorEffect="non-scaling-stroke"
              />
              <rect
                x="149.5"
                y="240"
                width="20"
                height="20"
                transform="rotate(90 149.5 240)"
                stroke="currentColor"
                vectorEffect="non-scaling-stroke"
              />
              <rect
                x="159.5"
                y="240"
                width="20"
                height="10"
                transform="rotate(90 159.5 240)"
                stroke="currentColor"
                vectorEffect="non-scaling-stroke"
              />
            </g>

            {/* golden spiral */}
            <path
              className="text-border"
              d="M149.643 239.897C155.106 239.897 159.619 244.414 159.619 249.882C159.619 255.35 155.106 259.868 149.643 259.868C138.717 259.868 129.69 250.833 129.69 239.897C129.69 223.493 143.23 209.941 159.619 209.941C186.935 209.941 209.5 232.527 209.5 259.868C209.5 303.613 173.396 339.75 129.69 339.75C58.6695 339.75 -1.22732e-05 281.027 -9.16589e-06 209.941C-4.14648e-06 95.1103 94.7738 0.24998 209.5 0.249985C395.69 0.250001 549.5 154.06 549.5 340.25"
              stroke="currentColor"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          </svg>

          {/* Desktop Golden Spiral Blueprint Wireframe */}
          <svg
            className="pointer-events-none absolute inset-0 overflow-visible text-line hidden md:block"
            viewBox="0 0 340 210"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <g className="text-line">
              <path
                d="M105.1 -170.853L464.633 411.625"
                stroke="currentColor"
                strokeDasharray="4 2"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d="M-267.831 375.247L600.141 -159.777"
                stroke="currentColor"
                strokeDasharray="4 2"
                vectorEffect="non-scaling-stroke"
              />
            </g>

            <g>
              <path
                d="M260 0.5V80"
                stroke="currentColor"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d="M339.5 80.5H210"
                stroke="currentColor"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d="M210 210V0.5"
                stroke="currentColor"
                vectorEffect="non-scaling-stroke"
              />
            </g>

            <g>
              <rect
                x="210"
                y="50.5"
                width="30"
                height="30"
                stroke="currentColor"
                vectorEffect="non-scaling-stroke"
              />
              <rect
                x="240"
                y="60.5"
                width="20"
                height="20"
                stroke="currentColor"
                vectorEffect="non-scaling-stroke"
              />
              <rect
                x="240"
                y="50.5"
                width="20"
                height="10"
                stroke="currentColor"
                vectorEffect="non-scaling-stroke"
              />
            </g>

            {/* golden spiral */}
            <path
              className="text-border"
              d="M239.897 60.3571C239.897 54.894 244.414 50.381 249.882 50.381C255.35 50.381 259.868 54.894 259.868 60.3571C259.868 71.2835 250.833 80.3095 239.897 80.3095C223.493 80.3095 209.941 66.7704 209.941 50.381C209.941 23.0652 232.527 0.499999 259.868 0.5C303.613 0.499995 339.75 36.6043 339.75 80.3095C339.75 151.33 281.027 210 209.941 210C95.1103 210 0.25 115.226 0.25 0.5C0.250008 -185.69 154.06 -339.5 340.25 -339.5"
              stroke="currentColor"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          </svg>

          {/* Responsive Golden Ratio Content Grid */}
          <div className="relative grid grid-cols-1 md:grid-cols-[1.618fr_minmax(0,1fr)] items-center p-4 sm:p-6 lg:p-10 min-h-[460px] sm:min-h-[520px]">
            <MainContent
              onPronounce={handlePronounce}
              onExploreDemo={onExploreDemo}
              isDemoLoading={isDemoLoading}
              className="z-10 max-w-2xl"
            />
            <div className="hidden md:block" />
          </div>
        </div>
      </div>
    </div>
  );
}

interface MainContentProps {
  className?: string;
  onPronounce?: () => void;
  onExploreDemo?: () => void;
  isDemoLoading?: boolean;
}

function MainContent({
  className,
  onPronounce,
  onExploreDemo,
  isDemoLoading,
}: MainContentProps) {
  return (
    <div
      className={cn(
        "flex flex-col justify-center overflow-hidden",
        className
      )}
    >
      <h1 className="mb-4 font-heading text-[2.5rem]/none font-medium tracking-tight text-foreground sm:mb-6 sm:text-6xl md:text-5xl lg:text-6xl xl:text-7xl">
        Zero-conflict timetables for any university.
      </h1>

      <p className="mb-6 text-base leading-normal! text-muted-foreground sm:mb-8 sm:text-xl sm:text-balance md:text-lg lg:text-xl">
        Asquare{" "}
        <span className="font-mono text-xs sm:text-sm font-medium text-muted-foreground tracking-normal align-middle">
          (A²)
        </span>{" "}
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={onPronounce}
          className="relative top-0.5 inline-flex h-11 w-11 sm:h-11 sm:w-11 -my-3 -mx-1.5 border-transparent p-0 text-muted-foreground hover:text-foreground hover:bg-transparent active:scale-[0.97]"
          aria-label="Pronunciation"
          title="Listen to pronunciation"
        >
          <Volume2Icon className="size-[1em]" />
        </Button>{" "}
        provides{" "}
        <strong className="font-normal text-foreground">professional,</strong>{" "}
        <strong className="font-normal text-foreground">mathematically proven</strong>{" "}
        autonomous collegiate timetable scheduling and emergency schedule adaptation based on your institutional constraints.
      </p>

      <div className="flex flex-wrap items-center gap-3 sm:gap-4">
        <Button className="border-none px-4 sm:px-8 h-11 sm:h-11 min-h-[44px]" size="lg" asChild>
          <Link to="/signup">Start free setup</Link>
        </Button>

        <Button
          className="px-4 sm:px-8 h-11 sm:h-11 min-h-[44px]"
          variant="outline"
          size="lg"
          onClick={onExploreDemo}
          disabled={isDemoLoading}
        >
          {isDemoLoading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Launching demo...</span>
            </>
          ) : (
            <span>Explore live demo</span>
          )}
        </Button>
      </div>
    </div>
  );
}

export default function Hero01Demo() {
  return <Hero01 />;
}
