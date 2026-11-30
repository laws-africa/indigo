<?xml version="1.0" encoding="UTF-8"?>

<xsl:stylesheet version="2.0"
                xmlns:akn="http://docs.oasis-open.org/legaldocml/ns/akn/3.0"
                xmlns:fo="http://www.w3.org/1999/XSL/Format"
                xmlns:field="urn:indigo:fill-in" exclude-result-prefixes="field"
                xmlns:xsl="http://www.w3.org/1999/XSL/Transform">

  <!-- headings -->
  <xsl:template match="akn:h1">
    <fo:block font-size="{$fontsize-h1}" margin-top="{$para-spacing}" keep-with-next="always">
      <fo:inline font-weight="bold">
        <xsl:apply-templates/>
      </fo:inline>
    </fo:block>
  </xsl:template>

  <xsl:template match="akn:h2">
    <fo:block font-size="{$fontsize-h2}" keep-with-next="always">
      <fo:inline font-weight="bold">
        <xsl:apply-templates/>
      </fo:inline>
    </fo:block>
  </xsl:template>

  <xsl:template match="akn:h3">
    <fo:block font-size="{$fontsize-h3}" keep-with-next="always">
      <xsl:apply-templates/>
    </fo:block>
  </xsl:template>

  <xsl:template match="akn:h4">
    <fo:block keep-with-next="always" font-size="{$fontsize-h4}">
      <xsl:apply-templates/>
    </fo:block>
  </xsl:template>

  <!-- crossheadings -->
  <xsl:template match="akn:crossHeading">
    <fo:block start-indent="0" margin-top="{$para-spacing}*1.5" font-size="{$fontsize-h3}" text-align="center"
              font-weight="bold" font-style="italic">
      <xsl:apply-templates/>
    </fo:block>
  </xsl:template>

  <!-- p and friends -->
  <xsl:template match="akn:listIntroduction | akn:listWrapUp | akn:p">
    <fo:block margin-top="{$para-spacing}">
      <xsl:call-template name="formatting-attributes"/>
      <xsl:if test="self::akn:listIntroduction or parent::akn:intro">
        <xsl:attribute name="keep-with-next">always</xsl:attribute>
      </xsl:if>
      <xsl:if test="self::akn:listWrapUp or parent::akn:wrapUp">
        <xsl:attribute name="keep-with-previous">always</xsl:attribute>
      </xsl:if>
      <xsl:call-template name="fill-in-paragraph-content"/>
    </fo:block>
  </xsl:template>

  <!-- Ordinary BRs use a block without top margin. In a flexible-field line
       owner, emit only a temporary marker; fill-in-paragraph-content must
       consume it before the final FO is passed to FOP. -->
  <xsl:template match="akn:br">
    <xsl:variable name="owner"><xsl:call-template name="fill-in-line-owner"/></xsl:variable>
    <xsl:variable name="flexible">
      <xsl:for-each select="ancestor::*[generate-id() = string($owner)]"><xsl:call-template name="fill-in-has-flexible-fields"/></xsl:for-each>
    </xsl:variable>
    <xsl:choose>
      <xsl:when test="string($flexible) != ''"><field:break/></xsl:when>
      <xsl:otherwise><fo:block><xsl:apply-templates/></fo:block></xsl:otherwise>
    </xsl:choose>
  </xsl:template>

</xsl:stylesheet>
