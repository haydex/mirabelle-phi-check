import React, {
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useDispatch } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";

import { ExamPicture } from "@/components/ExamPeek";
import MaterialIcon from "@/components/MaterialIcon";
import { IecExplorerContext, examIdOf } from "@/components/IecExplorerContext";
import { useExplorerShown } from "@/components/explorerShown";
import NavigationNumber from "@/components/NavigationNumber";
import ReviewStrip from "@/components/ReviewStrip";
import {
  findExams,
  findReviews,
  showInExplorer,
} from "@/components/navigationSearch";
import { placeOfViewerPath, walkOf } from "@/features/explorer/explorerPlaces";
import { useRecentPlaces } from "@/features/explorer/recentPlaces";
import { setCompactPanel } from "@/features/presentationSlice";
import { settingValue, useSettings } from "@/features/settings/settingsStore";
import { getAppearance, subscribeAppearance } from "@/lib/appearance";
import { useExamReview } from "@/lib/examReviews";
import { examTypeOf } from "@/lib/examType";
import { getRowInfo, peekRowInfo } from "@/lib/iecExplorerData";
import { messages } from "@/lib/messages";
import { notify } from "@/lib/notify";
import { findExamPath, findReviewPath } from "@/lib/openByNumber";

import "./NavigationExam.css";

/**
 * The exam's row as the IEC Explorer knows it, or null until it is known. In a
 * review the explorer asks for every exam through the same cache, so this adds
 * no request; it only moves the exam on screen to the front.
 */
function useExamRow(kind, id) {
  const [answer, setAnswer] = useState(null);
  useEffect(() => {
    if (!kind || !id) return undefined;
    let current = true;
    getRowInfo(kind, id, { urgent: true }).then(
      (info) => current && setAnswer({ kind, id, info }),
      () => {
        // Logged by the data layer. The type stays a dash.
      },
    );
    return () => {
      current = false;
    };
  }, [kind, id]);
  if (!kind || !id) return null;
  // Never the last exam's answer while this one's is on its way.
  const isForThisExam = answer?.kind === kind && answer.id === id;
  return isForThisExam ? answer.info : peekRowInfo(kind, id);
}

/** What the scan is (CT, MR…) and how it opens (Volume, Stack…). */
function ImageType({ kind, info }) {
  // A NIfTI file doesn't say what kind of scan it holds.
  const modality = info?.modality ?? (kind === "nifti" ? "NIfTI" : null);
  const type = examTypeOf(info);
  return (
    <>
      {modality && <span>{modality}</span>}
      {type && <span title={type.title}>{type.label}</span>}
    </>
  );
}

/**
 * How a typed number opens: each looks it up and gives back what opens it, or
 * null when there is nothing to open (NavigationNumber). Both stay in the
 * page's workflow, so Mask opens masks.
 */
function useOpenByNumber(place, examName) {
  const explorer = useContext(IecExplorerContext);
  const navigate = useNavigate();
  const dispatch = useDispatch();

  const goTo = (path) => () => {
    dispatch(setCompactPanel(null));
    navigate(path);
  };
  const openReview = async (id) => {
    const path = await findReviewPath(place, id);
    return path && goTo(path);
  };
  // In this review's list: the same move as Next, which keeps the filters.
  const openListed = (id) => {
    dispatch(setCompactPanel(null));
    explorer.onSelect(id);
  };
  const openExam = async (id) => {
    if (explorer?.items?.some((item) => examIdOf(item) === id)) {
      return () => openListed(id);
    }
    const { path, alone } = await findExamPath(place, id);
    return () => {
      goTo(path)();
      if (alone) notify.info(messages.navigation.openedAlone(examName, id));
    };
  };
  return { openReview, openExam, openListed };
}

/** The open review's exams, in list order, or none outside a review. */
function useReviewExamIds(place) {
  const explorer = useContext(IecExplorerContext);
  if (place?.scope !== "vr" || !Array.isArray(explorer?.items)) return [];
  return explorer.items.map(examIdOf).filter(Boolean);
}

/**
 * The exams as Next walks them: the explorer's search, filters and order
 * (NavigationPanel's walkedList has the same rule), or the review's own list
 * while the explorer shows none of this kind or has filtered the open exam out.
 */
function useWalkedExamIds(kind, reviewExamIds, id) {
  const shown = useExplorerShown();
  const follows = shown?.kind === kind && shown.ids.includes(id);
  return follows ? shown.ids : reviewExamIds;
}

/** Where a picture goes, while there is none to show. */
function NoPicture() {
  return <MaterialIcon icon="image" />;
}

/**
 * The open exam's place in its review's whole list, in the picture's corner as
 * on the strip's pictures. Nothing for an exam that isn't in the list.
 */
function ExamOrder({ ids, id }) {
  const place = ids.indexOf(id) + 1;
  if (place === 0) return null;
  const words = `Exam ${place.toLocaleString()} of ${ids.length.toLocaleString()}`;
  return (
    <span
      className="navigation-exam__order"
      role="img"
      aria-label={words}
      title={words}
    >
      {place.toLocaleString()}
    </span>
  );
}

/**
 * The cards' cube in the picture's other corner, on an exam that opens in 3D.
 * Nothing on any other exam, or until its type is known.
 */
function Mark3d({ info }) {
  const type = examTypeOf(info);
  if (!type?.is3d) return null;
  return (
    <span
      className="navigation-exam__3d"
      role="img"
      aria-label={type.title}
      title={type.title}
    >
      <MaterialIcon icon={type.icon} />
    </span>
  );
}

/**
 * What a number's line says while it is searched from: what is open, since the
 * field is where its number was. The number has a tile's class, so Safe
 * Screenshot hides it.
 */
function OpenNow({ id }) {
  return (
    <>
      Open now <span className="iec-tile__id">{id ?? "–"}</span>
    </>
  );
}

const getPictureLook = () => getAppearance().navigationPicture;

/**
 * Where the curator is, at a glance, in the Navigation panel: the exam on
 * screen as a large picture, with its number and type of image and its visual
 * review's number on it, and under it, joined to it, all of the review's exams
 * as a strip of pictures to scroll through and open from. With Appearance >
 * Navigation pictures on "Film strip", the large picture goes and the strip
 * is taller. A number is a dash until it is known, and the pictures' room is
 * kept while they load, so the buttons under them never move from one exam to
 * the next. The two numbers are also the search for another review or exam.
 *
 * @param {object} props
 * @param {string | number} [props.examId] the exam on screen, if any
 * @param {string} props.idLabel "IEC" or "File"
 */
export default function NavigationExam({ examId, idLabel }) {
  const { pathname } = useLocation();
  const place = placeOfViewerPath(pathname);
  const kind = walkOf(place?.format, place?.workflow)?.kind ?? null;
  const id = examId == null ? null : String(examId);
  const info = useExamRow(kind, id);
  // An exam on its own page: its review, if Posda named one. NIfTI files are
  // numbered apart, so one may share an IEC's number.
  const loneExam =
    place?.scope === "exam" && place.format === "dicom" ? place.id : null;
  const reviewOfLoneExam = useExamReview(loneExam);
  const reviewId = place?.scope === "vr" ? place.id : reviewOfLoneExam;
  const reviewExamIds = useReviewExamIds(place);
  const walkedExamIds = useWalkedExamIds(kind, reviewExamIds, id);
  const examName = idLabel === "File" ? "file" : "exam";
  const recent = useRecentPlaces();
  const look = useSyncExternalStore(subscribeAppearance, getPictureLook);
  const hasPicture = look !== "strip";
  // The number being searched from: "exam", "review" or neither.
  const [searching, setSearching] = useState(null);
  const searchingFrom = (which) => (isOn) => setSearching(isOn ? which : null);
  const factsRef = useRef(null);
  const { openReview, openExam, openListed } = useOpenByNumber(place, examName);
  useSettings();
  const editable = settingValue("typeNumbers") && place !== null;
  return (
    <div className={`navigation-exam${hasPicture ? "" : " is-strip-only"}`}>
      <div className="navigation-exam__open">
        {hasPicture && (
          <div className="navigation-exam__picture" aria-hidden="true">
            {kind && id ? (
              <ExamPicture kind={kind} id={id} atOnce />
            ) : (
              <NoPicture />
            )}
          </div>
        )}
        {hasPicture && <ExamOrder ids={walkedExamIds} id={id} />}
        {hasPicture && <Mark3d info={info} />}
        <dl ref={factsRef} className="navigation-exam__facts">
          <div>
            <dt>
              {searching === "exam" ? (
                <OpenNow id={id} />
              ) : idLabel === "File" ? (
                "File"
              ) : (
                "Exam"
              )}
            </dt>
            <dd className="navigation-exam__type">
              {searching !== "exam" && <ImageType kind={kind} info={info} />}
            </dd>
            <dd className="navigation-exam__id">
              <NavigationNumber
                value={id}
                name={examName}
                editable={editable}
                searching={searching === "exam"}
                onSearching={searchingFrom("exam")}
                placeholder="Number or series"
                hint={messages.navigation.examHint}
                find={(text) => findExams({ kind, ids: reviewExamIds, text })}
                anchorRef={factsRef}
                onOpenListed={openListed}
                onShowAll={showInExplorer}
                onLookUp={openExam}
              />
            </dd>
          </div>
          <div className="navigation-exam__review">
            <dt>
              {searching === "review" ? <OpenNow id={reviewId} /> : "Review"}
            </dt>
            <dd className="navigation-exam__id">
              <NavigationNumber
                value={reviewId}
                name="visual review"
                editable={editable}
                searching={searching === "review"}
                onSearching={searchingFrom("review")}
                placeholder="Number"
                hint={messages.navigation.reviewHint}
                find={(text) =>
                  findReviews({
                    recent,
                    format: place?.format,
                    current: reviewId,
                    text,
                  })
                }
                anchorRef={factsRef}
                onLookUp={openReview}
              />
            </dd>
          </div>
        </dl>
      </div>
      {place?.scope === "vr" && (
        <div className="navigation-exam__strip">
          {kind && reviewExamIds.length > 0 && (
            <ReviewStrip
              key={`${kind}:${reviewId}`}
              kind={kind}
              ids={walkedExamIds}
              current={id}
              onOpen={openListed}
            />
          )}
        </div>
      )}
    </div>
  );
}
