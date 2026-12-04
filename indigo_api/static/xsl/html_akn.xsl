<?xml version="1.0"?>
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0"
                xmlns:a="http://docs.oasis-open.org/legaldocml/ns/akn/3.0"
                exclude-result-prefixes="a">

  <!-- Keep this stylesheet self-contained: Indigo loads the whole file into
       the browser and executes it with XSLTProcessor. External xsl:include or
       xsl:import dependencies are not available in that context. -->
  <xsl:output method="html" />

  <!-- base URL of the resolver for resolving ref elements -->
  <xsl:param name="resolverUrl" />
  <!-- fully-qualified media URL to prepend to relative media urls -->
  <xsl:param name="mediaUrl" />
  <!-- 3-letter language code of document -->
  <xsl:param name="lang" />
  <!-- AKN document type (eg. act) -->
  <xsl:param name="documentType" />
  <!-- AKN document subtype (eg. by-law) -->
  <xsl:param name="subtype" />
  <!-- AKN country code (eg. za) -->
  <xsl:param name="country" />
  <!-- AKN locality code (eg. cpt) -->
  <xsl:param name="locality" />
  <!-- this is the aria label used for fillIn elements -->
  <xsl:param name="fillInLabel" select="'Blank field'"/>

  <!-- eId attribute is copied to id -->
  <xsl:template match="@eId">
    <xsl:attribute name="id">
      <xsl:value-of select="." />
    </xsl:attribute>
    <xsl:attribute name="data-eId">
      <xsl:value-of select="." />
    </xsl:attribute>
  </xsl:template>

  <!-- copy these attributes directly -->
  <xsl:template match="@colspan | @rowspan | @style | a:img/@alt">
    <xsl:copy />
  </xsl:template>

  <!-- special handling of @class to add both akn-foo and the actual class attribute, if it exists -->
  <xsl:template name="class">
    <xsl:param name="extra" select="''"/>
    <xsl:variable name="flexible"><xsl:call-template name="fill-in-has-flexible-fields"/></xsl:variable>
    <xsl:attribute name="class">
      <xsl:value-of select="concat('akn-', local-name())"/>
      <xsl:if test="@class">
        <xsl:value-of select="concat(' ', @class)" />
      </xsl:if>
      <xsl:if test="string($flexible) != ''"><xsl:text> akn-fillIn-container</xsl:text></xsl:if>
      <xsl:if test="$extra != ''"><xsl:text> </xsl:text><xsl:value-of select="$extra"/></xsl:if>
    </xsl:attribute>
  </xsl:template>

  <xsl:template match="@class" />

  <!-- copy over attributes using a data- prefix, except for 'id' which is prefixed if necessary as-is -->
  <xsl:template match="@*">
    <xsl:variable name="attName" select="concat('data-', local-name(.))"/>
    <xsl:attribute name="{$attName}">
      <xsl:value-of select="." />
    </xsl:attribute>
  </xsl:template>

  <!-- 'hier-heading-' meta template; the different styles determine the content of the h2 -->
  <xsl:template name="hier-heading">
    <xsl:param name="hier-heading-style"/>
    <section>
      <xsl:call-template name="class"/>
      <xsl:apply-templates select="@*" />

      <h2>
        <xsl:choose>
          <xsl:when test="$hier-heading-style='hier-heading-next-line'">
            <xsl:call-template name="hier-heading-next-line"/>
          </xsl:when>
          <xsl:when test="$hier-heading-style='hier-heading-same-line'">
            <xsl:call-template name="hier-heading-same-line"/>
          </xsl:when>
          <xsl:when test="$hier-heading-style='hier-heading-same-line-no-name'">
            <xsl:call-template name="hier-heading-same-line-no-name"/>
          </xsl:when>
        </xsl:choose>
      </h2>

      <xsl:apply-templates select="a:subheading"/>

      <!-- note comes after heading, so not in bold, etc. -->
      <xsl:apply-templates select="a:heading//a:authorialNote | a:subheading//a:authorialNote" mode="content"/>

      <xsl:apply-templates select="./*[not(self::a:num | self::a:heading | self::a:subheading)]" />
    </section>
  </xsl:template>

  <!-- helper template for rendering just the text of elements' names when rendered before the num / heading -->
  <!-- TODO: add translations -->
  <xsl:template name="hier-heading-name">
    <xsl:if test="self::a:alinea">
      <xsl:text>Alinea </xsl:text>
    </xsl:if>
    <xsl:if test="self::a:article">
      <xsl:choose>
        <xsl:when test="$lang = 'afr'"><xsl:text>Artikel </xsl:text></xsl:when>
        <xsl:when test="$lang = 'ara'"><xsl:text>المادة </xsl:text></xsl:when>
        <xsl:when test="$lang = 'ell'"><xsl:text>Άρθρο </xsl:text></xsl:when>
        <xsl:when test="$lang = 'fra'"><xsl:text>Article </xsl:text></xsl:when>
        <xsl:when test="$lang = 'ind'"><xsl:text>Pasal </xsl:text></xsl:when>
        <xsl:when test="$lang = 'kor'">
          <xsl:choose>
            <xsl:when test="a:num">
              <xsl:text>제</xsl:text>
            </xsl:when>
            <xsl:otherwise>
              <xsl:text>조</xsl:text>
            </xsl:otherwise>
          </xsl:choose>
        </xsl:when>
        <xsl:when test="$lang = 'mkd'"><xsl:text>Член </xsl:text></xsl:when>
        <xsl:when test="$lang = 'por'"><xsl:text>Artigo </xsl:text></xsl:when>
        <xsl:when test="$lang = 'rus'"><xsl:text>Статья </xsl:text></xsl:when>
        <xsl:when test="$lang = 'spa'"><xsl:text>Artículo </xsl:text></xsl:when>
        <xsl:when test="$lang = 'sqi'"><xsl:text>Neni </xsl:text></xsl:when>
        <xsl:when test="$lang = 'swa'">
          <xsl:text>Ibara </xsl:text>
          <xsl:if test="a:num">
            <xsl:text>ya </xsl:text>
          </xsl:if>
        </xsl:when>
        <xsl:when test="$lang = 'tuk'"><xsl:text>Статья </xsl:text></xsl:when>
        <xsl:when test="$lang = 'tur'"><xsl:text>Madde </xsl:text></xsl:when>
        <xsl:when test="$lang = 'zho'"><xsl:text>第</xsl:text></xsl:when>
        <xsl:otherwise><xsl:text>Article </xsl:text></xsl:otherwise>
      </xsl:choose>
    </xsl:if>
    <xsl:if test="self::a:book">
      <xsl:choose>
        <xsl:when test="$lang = 'fra'"><xsl:text>Livre </xsl:text></xsl:when>
        <xsl:otherwise><xsl:text>Book </xsl:text></xsl:otherwise>
      </xsl:choose>
    </xsl:if>
    <xsl:if test="self::a:chapter">
      <xsl:choose>
        <xsl:when test="$lang = 'afr'"><xsl:text>Hoofstuk </xsl:text></xsl:when>
        <xsl:when test="$lang = 'ara'"><xsl:text>الفصل </xsl:text></xsl:when>
        <xsl:when test="$lang = 'cat'"><xsl:text>Capítol </xsl:text></xsl:when>
        <xsl:when test="$lang = 'ell'"><xsl:text>Κeφaλaιo </xsl:text></xsl:when>
        <xsl:when test="$lang = 'fra'"><xsl:text>Chapitre </xsl:text></xsl:when>
        <xsl:when test="$lang = 'ind'"><xsl:text>Bab </xsl:text></xsl:when>
        <xsl:when test="$lang = 'kor'">
          <xsl:choose>
            <xsl:when test="a:num">
              <xsl:text>제</xsl:text>
            </xsl:when>
            <xsl:otherwise>
              <xsl:text>장</xsl:text>
            </xsl:otherwise>
          </xsl:choose>
        </xsl:when>
        <xsl:when test="$lang = 'ndl'"><xsl:text>Isahluko </xsl:text></xsl:when>
        <xsl:when test="$lang = 'nor'"><xsl:text>Kapittel </xsl:text></xsl:when>
        <xsl:when test="$lang = 'nso'"><xsl:text>Kgaolo ya </xsl:text></xsl:when>
        <xsl:when test="$lang = 'por'"><xsl:text>Capítulo </xsl:text></xsl:when>
        <xsl:when test="$lang = 'rus'"><xsl:text>Глава </xsl:text></xsl:when>
        <xsl:when test="$lang = 'sot'"><xsl:text>Kgaolo </xsl:text></xsl:when>
        <xsl:when test="$lang = 'spa'"><xsl:text>Capitulo </xsl:text></xsl:when>
        <xsl:when test="$lang = 'ssw'"><xsl:text>Sehluko </xsl:text></xsl:when>
        <xsl:when test="$lang = 'swa'">
          <xsl:text>Sura </xsl:text>
          <xsl:if test="a:num">
            <xsl:text>ya </xsl:text>
          </xsl:if>
        </xsl:when>
        <xsl:when test="$lang = 'tuk'"><xsl:text>глава </xsl:text></xsl:when>
        <xsl:when test="$lang = 'tur'"><xsl:text>Bölüm </xsl:text></xsl:when>
        <xsl:when test="$lang = 'tsn'"><xsl:text>Kgaolo </xsl:text></xsl:when>
        <xsl:when test="$lang = 'tso'"><xsl:text>Kavanyisa ka </xsl:text></xsl:when>
        <xsl:when test="$lang = 'ven'"><xsl:text>Ndima ya </xsl:text></xsl:when>
        <xsl:when test="$lang = 'xho'"><xsl:text>Isahluko </xsl:text></xsl:when>
        <xsl:when test="$lang = 'zho'"><xsl:text>第</xsl:text></xsl:when>
        <xsl:when test="$lang = 'zul'"><xsl:text>Isahluko </xsl:text></xsl:when>
        <xsl:otherwise><xsl:text>Chapter </xsl:text></xsl:otherwise>
      </xsl:choose>
    </xsl:if>
    <xsl:if test="self::a:clause">
      <xsl:text>Clause </xsl:text>
    </xsl:if>
    <xsl:if test="self::a:division">
      <xsl:text>Division </xsl:text>
    </xsl:if>
    <xsl:if test="self::a:indent">
      <xsl:text>Indent </xsl:text>
    </xsl:if>
    <xsl:if test="self::a:level">
      <xsl:text>Level </xsl:text>
    </xsl:if>
    <xsl:if test="self::a:list">
      <xsl:text>List </xsl:text>
    </xsl:if>
    <xsl:if test="self::a:paragraph">
      <xsl:text>Paragraph </xsl:text>
    </xsl:if>
    <xsl:if test="self::a:part">
      <xsl:choose>
        <xsl:when test="$lang = 'afr'"><xsl:text>Deel </xsl:text></xsl:when>
        <xsl:when test="$lang = 'ara'"><xsl:text>الباب </xsl:text></xsl:when>
        <xsl:when test="$lang = 'deu'"><xsl:text>Abschnitt </xsl:text></xsl:when>
        <xsl:when test="$lang = 'ell'"><xsl:text>Μeρoς </xsl:text></xsl:when>
        <xsl:when test="$lang = 'fra'"><xsl:text>Partie </xsl:text></xsl:when>
        <xsl:when test="$lang = 'ind'"><xsl:text>Bagian </xsl:text></xsl:when>
        <xsl:when test="$lang = 'ndl'"><xsl:text>Ingcenye </xsl:text></xsl:when>
        <xsl:when test="$lang = 'nor'"/>
        <xsl:when test="$lang = 'nso'"><xsl:text>Karolo ya </xsl:text></xsl:when>
        <xsl:when test="$lang = 'por'"><xsl:text>Parte </xsl:text></xsl:when>
        <xsl:when test="$lang = 'sot'"><xsl:text>Karolo </xsl:text></xsl:when>
        <xsl:when test="$lang = 'sqi'"><xsl:text>Pjesa </xsl:text></xsl:when>
        <xsl:when test="$lang = 'ssw'"><xsl:text>Incenye </xsl:text></xsl:when>
        <xsl:when test="$lang = 'swa'">
          <xsl:text>Sehemu </xsl:text>
          <xsl:if test="a:num">
            <xsl:text>ya </xsl:text>
          </xsl:if>
        </xsl:when>
        <xsl:when test="$lang = 'tsn'"><xsl:text>Karolo </xsl:text></xsl:when>
        <xsl:when test="$lang = 'tso'"><xsl:text>Xiphemu xa </xsl:text></xsl:when>
        <xsl:when test="$lang = 'ven'"><xsl:text>Tshipiḓa tsha </xsl:text></xsl:when>
        <xsl:when test="$lang = 'xho'"><xsl:text>iCandelo </xsl:text></xsl:when>
        <xsl:when test="$lang = 'zul'"><xsl:text>Ingxenye </xsl:text></xsl:when>
        <xsl:otherwise><xsl:text>Part </xsl:text></xsl:otherwise>
      </xsl:choose>
    </xsl:if>
    <xsl:if test="self::a:point">
      <xsl:text>Point </xsl:text>
    </xsl:if>
    <xsl:if test="self::a:proviso">
      <xsl:text>Proviso </xsl:text>
    </xsl:if>
    <xsl:if test="self::a:rule">
      <xsl:text>Rule </xsl:text>
    </xsl:if>
    <xsl:if test="self::a:section">
      <xsl:text>Section </xsl:text>
    </xsl:if>
    <xsl:if test="self::a:subchapter">
      <xsl:choose>
        <xsl:when test="$lang = 'fra'"><xsl:text>Sous-chapitre </xsl:text></xsl:when>
        <xsl:otherwise><xsl:text>Sub-chapter </xsl:text></xsl:otherwise>
      </xsl:choose>
    </xsl:if>
    <xsl:if test="self::a:subclause">
      <xsl:text>Subclause </xsl:text>
    </xsl:if>
    <xsl:if test="self::a:subdivision">
      <xsl:text>Subdivision </xsl:text>
    </xsl:if>
    <xsl:if test="self::a:sublist">
      <xsl:text>Sublist </xsl:text>
    </xsl:if>
    <xsl:if test="self::a:subparagraph">
      <xsl:text>Subparagraph </xsl:text>
    </xsl:if>
    <xsl:if test="self::a:subpart">
      <xsl:text>Subpart </xsl:text>
    </xsl:if>
    <xsl:if test="self::a:subrule">
      <xsl:text>Subrule </xsl:text>
    </xsl:if>
    <xsl:if test="self::a:subsection">
      <xsl:choose>
        <xsl:when test="$lang = 'fra'"><xsl:text>Sous-section </xsl:text></xsl:when>
        <xsl:otherwise><xsl:text>Subsection </xsl:text></xsl:otherwise>
      </xsl:choose>
    </xsl:if>
    <xsl:if test="self::a:subtitle">
      <xsl:choose>
        <xsl:when test="$lang = 'fra'"><xsl:text>Sous-titre </xsl:text></xsl:when>
        <xsl:otherwise><xsl:text>Sub-title </xsl:text></xsl:otherwise>
      </xsl:choose>
    </xsl:if>
    <xsl:if test="self::a:title">
      <xsl:choose>
        <xsl:when test="$lang = 'fra'"><xsl:text>Titre </xsl:text></xsl:when>
        <xsl:when test="$lang = 'spa'"><xsl:text>Título </xsl:text></xsl:when>
        <xsl:when test="$lang = 'sqi'"><xsl:text>Kreu </xsl:text></xsl:when>
        <xsl:otherwise><xsl:text>Title </xsl:text></xsl:otherwise>
      </xsl:choose>
    </xsl:if>
    <xsl:if test="self::a:tome">
      <xsl:text>Tome </xsl:text>
    </xsl:if>
    <xsl:if test="self::a:transitional">
      <xsl:text>Transitional </xsl:text>
    </xsl:if>
  </xsl:template>

  <!-- hierarchical elements with h2 headings:
       - name, e.g. 'Chapter', and num on one line
       - heading on the next -->
  <xsl:template name="hier-heading-next-line">
    <xsl:call-template name="hier-heading-name"/>
    <xsl:value-of select="a:num" />
    <xsl:if test="./a:heading">
      <br/>
    </xsl:if>
    <xsl:apply-templates select="a:heading" mode="inline" />
  </xsl:template>

  <xsl:template match="a:book | a:chapter | a:title | a:tome">
    <xsl:call-template name="hier-heading">
      <xsl:with-param name="hier-heading-style">hier-heading-next-line</xsl:with-param>
    </xsl:call-template>
  </xsl:template>

  <!-- helper template used in each 'hier-heading-same-line' template -->
  <xsl:template name="optional-dash">
    <!-- the num of the element -->
    <xsl:param name="num"/>
    <!-- final character of num (if there is one) -->
    <xsl:variable name="terminus">
      <xsl:value-of select="substring($num, string-length($num))"/>
    </xsl:variable>
    <xsl:if test="not($terminus='.' or $terminus=':')">
      <xsl:text> –</xsl:text>
    </xsl:if>
    <xsl:text> </xsl:text>
  </xsl:template>

  <!-- hierarchical elements with h2 headings:
       - name, e.g. 'Part'
       - num
       - optional dash, if num doesn't end in "." or ":"
       - heading
       on one line -->
  <xsl:template name="hier-heading-same-line">
    <xsl:call-template name="hier-heading-name"/>
    <xsl:value-of select="a:num" />
    <xsl:if test="./a:heading">
      <xsl:call-template name="optional-dash">
        <xsl:with-param name="num" select="a:num"/>
      </xsl:call-template>
    </xsl:if>
    <xsl:apply-templates select="a:heading" mode="inline" />
  </xsl:template>

  <xsl:template match="a:article | a:clause | a:part">
    <xsl:call-template name="hier-heading">
      <xsl:with-param name="hier-heading-style">hier-heading-same-line</xsl:with-param>
    </xsl:call-template>
  </xsl:template>

  <!-- other hierarchical elements with h2 headings:
       - num
       - optional dash, if num doesn't end in "." or ":"
       - heading
       on one line -->
  <xsl:template name="hier-heading-same-line-no-name">
    <xsl:value-of select="a:num" />
    <xsl:if test="./a:heading and ./a:num">
      <xsl:call-template name="optional-dash">
        <xsl:with-param name="num" select="a:num"/>
      </xsl:call-template>
    </xsl:if>
    <xsl:apply-templates select="a:heading" mode="inline" />
  </xsl:template>

  <xsl:template match="a:division | a:subchapter | a:subclause | a:subdivision | a:subpart | a:subtitle">
    <xsl:call-template name="hier-heading">
      <xsl:with-param name="hier-heading-style">hier-heading-same-line-no-name</xsl:with-param>
    </xsl:call-template>
  </xsl:template>

  <!-- hierarchical and speech hierarchical (and container) elements with optional num, heading and subheading -->
  <xsl:template match="a:section | a:rule
                       | a:address | a:adjournment | a:administrationOfOath | a:communication | a:debateSection
                       | a:declarationOfVote | a:ministerialStatements | a:nationalInterest | a:noticesOfMotion
                       | a:oralStatements | a:papers | a:personalStatements | a:petitions | a:pointOfOrder | a:prayers
                       | a:proceduralMotions | a:questions | a:resolutions | a:rollCall | a:writtenStatements
                       | a:answer | a:other | a:question | a:speech | a:speechGroup">
    <section>
      <xsl:call-template name="class"/>
      <xsl:apply-templates select="@*" />
      <xsl:if test="a:num or a:heading">
        <h3>
          <xsl:value-of select="a:num" />
          <xsl:choose>
            <xsl:when test="self::a:debateSection">
              <xsl:if test="./a:heading and ./a:num">
                <xsl:text> – </xsl:text>
              </xsl:if>
            </xsl:when>
            <xsl:otherwise>
              <xsl:text> </xsl:text>
            </xsl:otherwise>
          </xsl:choose>
          <xsl:apply-templates select="a:heading" mode="inline" />
        </h3>
      </xsl:if>
      <xsl:apply-templates select="a:subheading"/>

      <!-- note comes after heading, so not in bold, etc. -->
      <xsl:apply-templates select="a:heading//a:authorialNote | a:subheading//a:authorialNote" mode="content"/>

      <xsl:apply-templates select="./*[not(self::a:num | self::a:heading | self::a:subheading)]" />
    </section>
  </xsl:template>

  <!-- generic hierarchical elements are all styled the same -->
  <xsl:template match="a:alinea | a:indent | a:level | a:list | a:paragraph  | a:point | a:proviso | a:sublist | a:subparagraph | a:subrule | a:subsection | a:transitional">
    <section>
      <xsl:call-template name="class"/>
      <!-- indented elements without numbers should not be indented -->
      <xsl:if test="not(a:num)">
        <xsl:attribute name="class"><xsl:value-of select="concat('akn-', local-name(), ' akn--no-indent')"/></xsl:attribute>
      </xsl:if>
      <xsl:apply-templates select="@*" />
      <xsl:apply-templates select="a:num | a:heading | a:subheading"/>
      <xsl:apply-templates select="a:heading//a:authorialNote | a:subheading//a:authorialNote" mode="content"/>
      <xsl:apply-templates select="./*[not(self::a:num | self::a:heading | self::a:subheading)]" />
    </section>
  </xsl:template>

  <xsl:template match="a:crossHeading">
    <h3>
      <xsl:call-template name="class"/>
      <xsl:apply-templates select="@*" />
      <xsl:apply-templates />
    </h3>
    <!-- note comes after heading, so not in bold, etc. -->
    <xsl:apply-templates select=".//a:authorialNote" mode="content"/>
  </xsl:template>

  <xsl:template name="subheading">
    <xsl:call-template name="class"/>
    <xsl:apply-templates select="@*"/>
    <xsl:apply-templates/>
  </xsl:template>

  <xsl:template match="a:subheading">
    <xsl:choose>
      <!-- container subheadings are h3 -->
      <!-- TODO: simplify this? -->
      <xsl:when test="parent::a:article | parent::a:book | parent::a:chapter | parent::a:clause | parent::a:division | parent::a:part | parent::a:subchapter | parent::a:subclause | parent::a:subdivision | parent::a:subpart | parent::a:subtitle | parent::a:title | parent::a:tome">
        <h3>
          <xsl:call-template name="subheading"/>
        </h3>
      </xsl:when>
      <!-- all other subheadings are h4 -->
      <xsl:otherwise>
        <h4>
          <xsl:call-template name="subheading"/>
        </h4>
      </xsl:otherwise>
    </xsl:choose>
  </xsl:template>

  <!-- block quotes -->
  <xsl:template match="a:embeddedStructure">
    <span>
      <xsl:call-template name="class"/>
      <xsl:apply-templates select="@*"/>
      <!-- opening quote character -->
      <xsl:if test="@startQuote">
        <span class="akn-embeddedStructure--startQuote">
          <xsl:value-of select="@startQuote"/>
        </span>
      </xsl:if>
      <span class="akn-embeddedStructure--content">
        <xsl:apply-templates/>
      </span>
    </span>
  </xsl:template>

  <!-- components/schedules -->
  <xsl:template match="a:attachment">
    <div>
      <xsl:call-template name="class"/>
      <xsl:apply-templates select="@*" />
      <xsl:apply-templates />
    </div>
  </xsl:template>

  <xsl:template match="a:meta" />

  <xsl:template match="a:attachment/a:heading | a:attachment/a:subheading">
    <h2>
      <xsl:call-template name="class"/>
      <xsl:apply-templates select="@*" />
      <xsl:apply-templates />
    </h2>
    <!-- note comes after heading, so not in bold, etc. -->
    <xsl:apply-templates select=".//a:authorialNote" mode="content"/>
  </xsl:template>

  <!-- these components don't have ids in AKN, so add them -->
  <xsl:template match="a:coverPage | a:preface | a:preamble | a:conclusions">
    <section>
      <xsl:call-template name="class"/>
      <xsl:attribute name="id">
        <xsl:value-of select="local-name()" />
      </xsl:attribute>
      <xsl:apply-templates select="@*" />

      <!-- by-laws in ZA get a Preamble heading -->
      <xsl:if test="self::a:preamble and $subtype = 'by-law' and $country = 'za'">
        <h3>
          <xsl:choose>
            <xsl:when test="$lang = 'afr'"><xsl:text>Aanhef</xsl:text></xsl:when>
            <xsl:otherwise><xsl:text>Preamble</xsl:text></xsl:otherwise>
          </xsl:choose>
        </h3>
      </xsl:if>

      <xsl:apply-templates />
    </section>
  </xsl:template>

  <!-- references -->
  <xsl:template match="a:ref">
    <!-- Create an A element that links to this ref -->
    <a data-href="{@href}">
      <xsl:call-template name="class"/>
      <xsl:attribute name="href">
        <xsl:choose>
          <xsl:when test="starts-with(@href, '/')">
              <xsl:value-of select="concat($resolverUrl, @href)" />
          </xsl:when>
          <xsl:otherwise>
              <xsl:value-of select="@href" />
          </xsl:otherwise>
        </xsl:choose>
      </xsl:attribute>
      <xsl:apply-templates select="@*[local-name() != 'href']" />
      <xsl:apply-templates />
    </a>
  </xsl:template>

  <!-- images -->
  <xsl:template match="a:img">
    <img>
      <xsl:call-template name="class"/>
      <xsl:apply-templates select="@*" />

      <!-- make relative image URLs absolute, using the mediaUrl as a base -->
      <xsl:attribute name="src">
        <xsl:choose>
          <xsl:when test="starts-with(@src, 'http://') or starts-with(@src, 'https://')">
            <!-- already absolute -->
            <xsl:value-of select="@src" />
          </xsl:when>
          <xsl:otherwise>
            <xsl:value-of select="concat($mediaUrl, @src)" />
          </xsl:otherwise>
        </xsl:choose>
      </xsl:attribute>
    </img>
  </xsl:template>

  <!-- Rendering must succeed for odd source markup. Ignore unsupported widths
       for layout and use a fixed 2em blank where a flexible field cannot safely
       end a line. html_akn.xsl keeps an inline copy for browser use; keep both
       helper copies' width, ownership and placement rules in sync. -->
  <xsl:template name="fill-in-width">
    <xsl:variable name="width" select="normalize-space(@width)"/>
    <xsl:variable name="unit" select="substring($width, string-length($width) - 1)"/>
    <xsl:variable name="length" select="substring($width, 1, string-length($width) - 2)"/>
    <xsl:if test="($unit='em' or $unit='mm' or $unit='cm' or $unit='pt') and number($length) &gt; 0 and number($length) - number($length) = 0 and translate($length, '0123456789.', '') = '' and substring($length, string-length($length)) != '.'">
      <xsl:value-of select="$width"/>
    </xsl:if>
  </xsl:template>

  <!-- Return the source ID of the nearest line owner. Only a supported width
       makes a content field a boundary; invalid-width wrappers stay inline.
       Never borrow an owner outside a note body, table cell or structural quotation. -->
  <xsl:template name="fill-in-line-owner">
    <xsl:for-each select="parent::*">
      <xsl:choose>
        <xsl:when test="self::a:p or self::a:listIntroduction or self::a:listWrapUp">
          <xsl:value-of select="generate-id()"/>
        </xsl:when>
        <xsl:when test="self::a:authorialNote or self::a:td or self::a:th or self::a:embeddedStructure"/>
        <xsl:when test="self::a:fillIn">
          <xsl:variable name="width"><xsl:call-template name="fill-in-width"/></xsl:variable>
          <xsl:choose>
            <xsl:when test="string($width) != ''"><xsl:value-of select="generate-id()"/></xsl:when>
            <xsl:otherwise><xsl:call-template name="fill-in-line-owner"/></xsl:otherwise>
          </xsl:choose>
        </xsl:when>
        <xsl:otherwise><xsl:call-template name="fill-in-line-owner"/></xsl:otherwise>
      </xsl:choose>
    </xsl:for-each>
  </xsl:template>

  <!-- Walk the source tree explicitly, stopping at the owning boundary. A
       nested note has its own text scope; its body must not count as trailing
       text after a blank in the containing paragraph. -->
  <xsl:template name="fill-in-following-line-content">
    <xsl:param name="owner"/>
    <xsl:choose>
      <xsl:when test="following-sibling::node()">
        <xsl:for-each select="following-sibling::node()[1]">
          <xsl:call-template name="fill-in-inspect-line-node"><xsl:with-param name="owner" select="$owner"/></xsl:call-template>
        </xsl:for-each>
      </xsl:when>
      <xsl:when test="parent::*[generate-id() != string($owner)]">
        <xsl:for-each select="parent::*">
          <xsl:call-template name="fill-in-following-line-content"><xsl:with-param name="owner" select="$owner"/></xsl:call-template>
        </xsl:for-each>
      </xsl:when>
    </xsl:choose>
  </xsl:template>

  <xsl:template name="fill-in-inspect-line-node">
    <xsl:param name="owner"/>
    <xsl:choose>
      <xsl:when test="self::a:br">break</xsl:when>
      <xsl:when test="self::text()[normalize-space()] or self::a:fillIn or self::a:img">content</xsl:when>
      <xsl:when test="node() and not(self::a:authorialNote or self::a:td or self::a:th or self::a:embeddedStructure or self::a:p or self::a:listIntroduction or self::a:listWrapUp)">
        <xsl:for-each select="node()[1]">
          <xsl:call-template name="fill-in-inspect-line-node"><xsl:with-param name="owner" select="$owner"/></xsl:call-template>
        </xsl:for-each>
      </xsl:when>
      <xsl:otherwise>
        <xsl:call-template name="fill-in-following-line-content"><xsl:with-param name="owner" select="$owner"/></xsl:call-template>
      </xsl:otherwise>
    </xsl:choose>
  </xsl:template>

  <xsl:template name="fill-in-is-flexible">
    <xsl:variable name="width"><xsl:call-template name="fill-in-width"/></xsl:variable>
    <xsl:if test="string($width) = '' and not(normalize-space()) and not(*)">
      <xsl:variable name="owner"><xsl:call-template name="fill-in-line-owner"/></xsl:variable>
      <xsl:if test="string($owner) != ''">
        <xsl:variable name="later">
          <xsl:call-template name="fill-in-following-line-content"><xsl:with-param name="owner" select="$owner"/></xsl:call-template>
        </xsl:variable>
        <xsl:if test="string($later) != 'content'">1</xsl:if>
      </xsl:if>
    </xsl:if>
  </xsl:template>

  <!-- Called on a possible owner. Return nonempty only for its own flexible
       descendants, excluding blanks bounded by a nested field or note. -->
  <xsl:template name="fill-in-has-flexible-fields">
    <xsl:if test="self::a:p or self::a:listIntroduction or self::a:listWrapUp or self::a:fillIn">
      <xsl:variable name="width"><xsl:if test="self::a:fillIn"><xsl:call-template name="fill-in-width"/></xsl:if></xsl:variable>
      <xsl:if test="not(self::a:fillIn) or string($width) != ''">
        <xsl:variable name="owner" select="generate-id()"/>
        <xsl:for-each select=".//a:fillIn[not(normalize-space()) and not(*)]">
          <xsl:variable name="candidate-owner"><xsl:call-template name="fill-in-line-owner"/></xsl:variable>
          <xsl:if test="string($candidate-owner) = $owner"><xsl:call-template name="fill-in-is-flexible"/></xsl:if>
        </xsl:for-each>
      </xsl:if>
    </xsl:if>
  </xsl:template>

  <!-- data-width retains source metadata; CSS width controls HTML layout.
       Generated structural classes never become authored AKN classes. -->
  <xsl:template match="a:fillIn">
    <xsl:variable name="width"><xsl:call-template name="fill-in-width"/></xsl:variable>
    <xsl:variable name="flexible"><xsl:call-template name="fill-in-is-flexible"/></xsl:variable>
    <xsl:variable name="kind"><xsl:choose>
      <xsl:when test="normalize-space() or *">
        <xsl:text>akn-fillIn--content</xsl:text>
        <xsl:if test="string($width) != ''"><xsl:text> akn-fillIn--sized</xsl:text></xsl:if>
      </xsl:when>
      <xsl:when test="string($width) != ''">akn-fillIn--fixed</xsl:when>
      <xsl:when test="string($flexible) != ''">akn-fillIn--line</xsl:when>
      <xsl:otherwise>akn-fillIn--fixed</xsl:otherwise>
    </xsl:choose></xsl:variable>
    <span>
      <xsl:call-template name="class"><xsl:with-param name="extra" select="string($kind)"/></xsl:call-template>
      <xsl:apply-templates select="@*"/>
      <xsl:if test="string($width) != '' or (not(normalize-space()) and not(*) and string($flexible) = '')">
        <xsl:attribute name="style"><xsl:if test="@style"><xsl:value-of select="@style"/>;</xsl:if>width:<xsl:choose>
          <xsl:when test="string($width) != ''"><xsl:value-of select="$width"/></xsl:when>
          <xsl:otherwise>2em</xsl:otherwise>
        </xsl:choose></xsl:attribute>
      </xsl:if>
      <xsl:choose>
        <xsl:when test="normalize-space() or *"><xsl:apply-templates/></xsl:when>
        <xsl:otherwise>
          <xsl:attribute name="role">img</xsl:attribute>
          <xsl:attribute name="aria-label"><xsl:choose><xsl:when test="@title"><xsl:value-of select="@title"/></xsl:when><xsl:otherwise><xsl:value-of select="$fillInLabel"/></xsl:otherwise></xsl:choose></xsl:attribute>
        </xsl:otherwise>
      </xsl:choose>
    </span>
  </xsl:template>

  <!-- empty p tags must take up space in HTML, so add an nbsp;
       empty means no child elements and only whitespace content -->
  <xsl:template match="a:p[not(*) and not(normalize-space())]">
    <span>
      <xsl:call-template name="class"/>
      <xsl:apply-templates select="@*" />
      <xsl:text>&#160;</xsl:text>
    </span>
  </xsl:template>

  <!-- authorial notes are made up of two parts:
       1. a reference, inline where the note appears (the default)
       2. the content, as a block element (mode=content)
  -->
  <xsl:template match="a:authorialNote">
    <a>
      <xsl:attribute name="href">
        <xsl:value-of select="concat('#', @eId)" />
      </xsl:attribute>
      <xsl:value-of select="@marker"/>
    </a>
  </xsl:template>

  <xsl:template match="a:authorialNote" mode="content">
    <span>
      <xsl:call-template name="class"/>
      <xsl:apply-templates select="@*" />
      <span class="akn-authorialNote--marker">
        <sup><xsl:value-of select="@marker"/></sup>
      </span>
      <span class="akn-authorialNote--content">
        <xsl:apply-templates />
      </span>
    </span>
  </xsl:template>

  <!-- These are elements that can contain an authorial note.
       This determines at what point the footnote content is shown.
  -->
  <xsl:template match="a:*[self::a:p or self::a:listIntroduction or self::a:listWrapUp][not(ancestor::a:table)][//a:authorialNote]">
    <span>
      <xsl:call-template name="class"/>
      <xsl:apply-templates select="@*" />
      <xsl:apply-templates />

      <xsl:apply-templates select=".//a:authorialNote" mode="content"/>
    </span>
  </xsl:template>

  <!-- for all nodes, generate a SPAN element with a class matching
       the AN name of the node and copy over the attributes -->
  <xsl:template match="*" name="generic-elem">
    <span>
      <xsl:call-template name="class"/>
      <xsl:apply-templates select="@*" />
      <xsl:apply-templates />
    </span>
  </xsl:template>

  <!-- Special inline mode which doesn't include the akn-foo marker.
       This is used mostly by blocks that format their own headings, and
       don't want akn-heading to be applied to heading elements. -->
  <xsl:template match="*" mode="inline">
    <xsl:apply-templates select="@*" />
    <xsl:apply-templates />
  </xsl:template>

  <!-- Render-only properties computed by the shared border planner. -->
  <xsl:template name="html-cell-borders">
    <xsl:attribute name="data-render-cell-borders"/>
    <xsl:attribute name="style">
      <xsl:if test="@style"><xsl:value-of select="@style"/><xsl:text>;</xsl:text></xsl:if>
      <xsl:text>border:none!important;</xsl:text>
      <xsl:if test="self::a:table"><xsl:text>border-collapse:collapse!important;</xsl:text></xsl:if>
      <xsl:for-each select="@render-border-top | @render-border-right | @render-border-bottom | @render-border-left">
        <xsl:if test=". = 'solid' or . = 'hidden'">
          <xsl:value-of select="substring-after(local-name(), 'render-')"/>
          <xsl:text>:</xsl:text>
          <xsl:choose>
            <xsl:when test=". = 'solid'"><xsl:text>1px solid var(--akn-cell-border-colour,#ddd)</xsl:text></xsl:when>
            <xsl:otherwise><xsl:text>hidden</xsl:text></xsl:otherwise>
          </xsl:choose>
          <xsl:text>!important;</xsl:text>
        </xsl:if>
      </xsl:for-each>
    </xsl:attribute>
  </xsl:template>

  <!-- For HTML table elements, copy them over then apply normal AN
       processing to their contents -->
  <xsl:template match="a:table">
    <div class="akn--table-container">
      <table>
        <xsl:call-template name="class"/>
        <xsl:apply-templates select="@*[not(local-name() = 'style' and ../@render-cell-borders)]" />
        <xsl:if test="@render-cell-borders"><xsl:call-template name="html-cell-borders"/></xsl:if>
        <xsl:apply-templates />
      </table>

      <!-- footnotes in table cells come after the table -->
      <xsl:apply-templates select=".//a:authorialNote" mode="content"/>
    </div>
  </xsl:template>

  <xsl:template match="a:tr | a:th | a:td">
    <xsl:element name="{local-name()}">
      <xsl:call-template name="class"/>
      <xsl:apply-templates select="@*[not(local-name() = 'style' and ../ancestor::a:table[1]/@render-cell-borders)]" />
      <xsl:if test="ancestor::a:table[1]/@render-cell-borders"><xsl:call-template name="html-cell-borders"/></xsl:if>
      <xsl:apply-templates />
    </xsl:element>
  </xsl:template>

  <!-- special HTML elements -->
  <xsl:template match="a:a">
    <a>
      <xsl:call-template name="class"/>
      <xsl:copy-of select="@href" />
      <xsl:apply-templates select="@*" />
      <xsl:apply-templates />
    </a>
  </xsl:template>

  <xsl:template match="a:abbr | a:b | a:i | a:span | a:sub | a:sup | a:u">
    <xsl:element name="{local-name()}">
      <xsl:call-template name="class"/>
      <xsl:apply-templates select="@*" />
      <xsl:apply-templates />
    </xsl:element>
  </xsl:template>

  <xsl:template match="a:eol | a:br">
    <br>
      <xsl:call-template name="class"/>
    </br>
  </xsl:template>

</xsl:stylesheet>
